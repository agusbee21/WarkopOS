import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as createSocketClient } from 'socket.io-client';
import { createDatabase } from '../src/db/connection.js';
import { initSchema } from '../src/db/schema.js';
import { seedDatabase } from '../src/db/seed.js';
import { createApp } from '../src/app.js';
import { cancelExpiredOrders } from '../src/services/orderService.js';

function startTestServer() {
  const db = createDatabase(':memory:');
  initSchema(db);
  seedDatabase(db, { defaultPin: '1234', storeWa: '6281234567890' });

  const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'warkop-uploads-'));
  const { server, io, socketBus } = createApp({ db, uploadsDir });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        db,
        io,
        socketBus,
        uploadsDir,
        async close() {
          io.close();
          await new Promise((r) => server.close(r));
          db.close();
          fs.rmSync(uploadsDir, { recursive: true, force: true });
        },
      });
    });
  });
}

test('Warkop MVP End-to-End API, Security, Transactions, Upload, Cron & Socket Rooms', async (t) => {
  const ctx = await startTestServer();
  t.after(async () => {
    await ctx.close();
  });

  // 1. Catalog & Seeder Idempotency
  await t.test('GET /api/menus returns categories, menus, modifiers and idempotent seed', async () => {
    seedDatabase(ctx.db, { defaultPin: '1234' }); // running second time should not duplicate
    const res = await fetch(`${ctx.baseUrl}/api/menus`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.categories.length, 4);
    assert.equal(data.menus.length, 12);
    const tubruk = data.menus.find((m) => m.name === 'Kopi Tubruk Robusta');
    assert.ok(tubruk);
    assert.equal(tubruk.base_price, 8000);
    assert.ok(tubruk.modifiers.length >= 5);
  });

  // 2. Server-side price integrity & required modifier validation
  let createdOrderA01;
  await t.test('POST /api/orders ignores manipulated frontend price and validates required modifiers', async () => {
    const catalog = await (await fetch(`${ctx.baseUrl}/api/menus`)).json();
    const tubruk = catalog.menus.find((m) => m.name === 'Kopi Tubruk Robusta');
    const esMod = tubruk.modifiers.find((m) => m.group_name === 'Penyajian' && m.name === 'Es'); // +2000
    const gulaNormal = tubruk.modifiers.find((m) => m.group_name === 'Gula' && m.name === 'Normal'); // +0
    const skmMod = tubruk.modifiers.find((m) => m.name === 'Susu Kental Manis'); // +2000

    // Missing required modifier group ('Gula') must be rejected
    const badRes = await fetch(`${ctx.baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: '04',
        payment_method: 'cashier',
        items: [{ menu_id: tubruk.id, quantity: 1, modifier_ids: [esMod.id] }],
      }),
    });
    assert.equal(badRes.status, 400);

    // Valid order with tampered total_price=1 and unit_price=1 -> backend must compute (8000+2000+2000)*2 = 24000
    const okRes = await fetch(`${ctx.baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: '04',
        wa_number: '0812-3456-7890',
        payment_method: 'cashier',
        total_price: 1,
        items: [
          {
            menu_id: tubruk.id,
            quantity: 2,
            unit_price: 1,
            modifier_ids: [esMod.id, gulaNormal.id, skmMod.id],
            notes: 'es sedikit',
          },
        ],
      }),
    });
    assert.equal(okRes.status, 201);
    createdOrderA01 = await okRes.json();
    assert.equal(createdOrderA01.order_code, '#A01');
    assert.equal(createdOrderA01.total_price, 24000);
    assert.equal(createdOrderA01.customer.wa_number, '6281234567890');
    assert.equal(createdOrderA01.customer.stamps_count, 0);
  });

  // 3. Atomic confirm + stamp increment + double-confirm guard
  await t.test('PATCH /api/cashier/orders/:id/confirm increments stamp atomically and blocks double-confirm', async () => {
    const res1 = await fetch(`${ctx.baseUrl}/api/cashier/orders/${createdOrderA01.id}/confirm`, {
      method: 'PATCH',
    });
    assert.equal(res1.status, 200);
    const updated = await res1.json();
    assert.equal(updated.status, 'preparing');
    assert.equal(updated.customer.stamps_count, 1);

    // Double-click confirm must fail with 409 and NOT add another stamp
    const res2 = await fetch(`${ctx.baseUrl}/api/cashier/orders/${createdOrderA01.id}/confirm`, {
      method: 'PATCH',
    });
    assert.equal(res2.status, 409);

    const statusRes = await fetch(`${ctx.baseUrl}/api/orders/A01`);
    assert.equal(statusRes.status, 200);
    const fetched = await statusRes.json();
    assert.equal(fetched.customer.stamps_count, 1);

    // Mark ready
    const readyRes = await fetch(`${ctx.baseUrl}/api/cashier/orders/${createdOrderA01.id}/ready`, {
      method: 'PATCH',
    });
    assert.equal(readyRes.status, 200);
    assert.equal((await readyRes.json()).status, 'ready');
  });

  // 4. PIN auth + Menu update + Out-of-stock rejection
  await t.test('PATCH /api/cashier/menus/:id requires PIN token and blocks ordering unavailable menu', async () => {
    const catalog = await (await fetch(`${ctx.baseUrl}/api/menus`)).json();
    const roti = catalog.menus.find((m) => m.name === 'Roti Bakar Cokelat Keju');

    // Without token -> 401
    const unauth = await fetch(`${ctx.baseUrl}/api/cashier/menus/${roti.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_available: false }),
    });
    assert.equal(unauth.status, 401);

    // Wrong PIN -> 401
    const wrongPin = await fetch(`${ctx.baseUrl}/api/cashier/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '9999' }),
    });
    assert.equal(wrongPin.status, 401);

    // Correct PIN -> 200 + token
    const goodPin = await fetch(`${ctx.baseUrl}/api/cashier/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '1234' }),
    });
    assert.equal(goodPin.status, 200);
    const { token } = await goodPin.json();
    assert.ok(token);

    // Update menu stock & price with valid token
    const patchRes = await fetch(`${ctx.baseUrl}/api/cashier/menus/${roti.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-cashier-token': token,
      },
      body: JSON.stringify({ is_available: false, base_price: 15000 }),
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.is_available, false);
    assert.equal(patched.base_price, 15000);

    // Ordering sold-out menu -> 409
    const orderSoldOut = await fetch(`${ctx.baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: '02',
        payment_method: 'cashier',
        items: [{ menu_id: roti.id, quantity: 1 }],
      }),
    });
    assert.equal(orderSoldOut.status, 409);
  });

  // 5. Multer QRIS proof upload validation
  await t.test('POST /api/uploads/qris accepts valid image and rejects non-image file', async () => {
    // Reject text file
    const badForm = new FormData();
    badForm.append('proof', new Blob(['hello world'], { type: 'text/plain' }), 'notes.txt');
    const badRes = await fetch(`${ctx.baseUrl}/api/uploads/qris`, {
      method: 'POST',
      body: badForm,
    });
    assert.equal(badRes.status, 400);

    // Accept PNG file (1x1 minimal PNG header)
    const pngBytes = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex'
    );
    const goodForm = new FormData();
    goodForm.append('proof', new Blob([pngBytes], { type: 'image/png' }), 'bukti.png');
    const goodRes = await fetch(`${ctx.baseUrl}/api/uploads/qris`, {
      method: 'POST',
      body: goodForm,
    });
    assert.equal(goodRes.status, 201);
    const uploaded = await goodRes.json();
    assert.match(uploaded.url, /^\/uploads\/qris-.*\.png$/);
  });

  // 6. Auto-cancel expired pending_payment orders
  await t.test('cancelExpiredOrders cancels unpaid orders older than 15 minutes', async () => {
    const catalog = await (await fetch(`${ctx.baseUrl}/api/menus`)).json();
    const pisang = catalog.menus.find((m) => m.name === 'Pisang Bakar Cokelat Susu');

    const res = await fetch(`${ctx.baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: '09',
        payment_method: 'cashier',
        items: [{ menu_id: pisang.id, quantity: 1 }],
      }),
    });
    assert.equal(res.status, 201);
    const staleOrder = await res.json();

    // Backdate created_at by 20 minutes to simulate timeout
    ctx.db
      .prepare("UPDATE orders SET created_at = datetime('now', '-20 minutes') WHERE id = ?")
      .run(staleOrder.id);

    const cancelled = cancelExpiredOrders(ctx.db, 15);
    assert.equal(cancelled.length, 1);
    assert.equal(cancelled[0].id, staleOrder.id);
    assert.equal(cancelled[0].status, 'cancelled');

    // Trying to confirm an auto-cancelled order must fail with 409
    const lateConfirm = await fetch(`${ctx.baseUrl}/api/cashier/orders/${staleOrder.id}/confirm`, {
      method: 'PATCH',
    });
    assert.equal(lateConfirm.status, 409);
  });

  // 7. Socket.io Room Isolation (cashier vs order_A03 vs order_A04)
  await t.test('Socket.io isolates order rooms so updates do not leak to other tables', async () => {
    const catalog = await (await fetch(`${ctx.baseUrl}/api/menus`)).json();
    const pisang = catalog.menus.find((m) => m.name === 'Pisang Bakar Cokelat Susu');

    const cashierClient = createSocketClient(ctx.baseUrl, { transports: ['websocket'] });
    const table4Client = createSocketClient(ctx.baseUrl, { transports: ['websocket'] });
    const table5Client = createSocketClient(ctx.baseUrl, { transports: ['websocket'] });

    try {
      await Promise.all([
        new Promise((r) => cashierClient.on('connect', r)),
        new Promise((r) => table4Client.on('connect', r)),
        new Promise((r) => table5Client.on('connect', r)),
      ]);

      cashierClient.emit('join_cashier');
      const newOrderPromise = new Promise((resolve) => cashierClient.once('new_order', resolve));

      // Create two orders
      const o1Res = await fetch(`${ctx.baseUrl}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          table_number: '04',
          payment_method: 'cashier',
          items: [{ menu_id: pisang.id, quantity: 1 }],
        }),
      });
      const orderMeja4 = await o1Res.json();

      const o2Res = await fetch(`${ctx.baseUrl}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          table_number: '05',
          payment_method: 'cashier',
          items: [{ menu_id: pisang.id, quantity: 1 }],
        }),
      });
      const orderMeja5 = await o2Res.json();

      const receivedByCashier = await newOrderPromise;
      assert.equal(receivedByCashier.order_code, orderMeja4.order_code);

      table4Client.emit('join_order', orderMeja4.order_code);
      table5Client.emit('join_order', orderMeja5.order_code);
      await new Promise((r) => setTimeout(r, 80));

      let table5Leaked = false;
      table5Client.on('order_updated', () => {
        table5Leaked = true;
      });

      const table4UpdatePromise = new Promise((resolve) =>
        table4Client.once('order_updated', resolve)
      );

      // Confirm only Meja 04
      const conf = await fetch(`${ctx.baseUrl}/api/cashier/orders/${orderMeja4.id}/confirm`, {
        method: 'PATCH',
      });
      assert.equal(conf.status, 200);

      const updateForMeja4 = await table4UpdatePromise;
      assert.equal(updateForMeja4.order_code, orderMeja4.order_code);
      assert.equal(updateForMeja4.status, 'preparing');

      await new Promise((r) => setTimeout(r, 100));
      assert.equal(table5Leaked, false, 'Update Meja 04 tidak boleh bocor ke HP Meja 05');
    } finally {
      cashierClient.disconnect();
      table4Client.disconnect();
      table5Client.disconnect();
    }
  });
});
