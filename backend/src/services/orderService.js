import { AppError } from '../utils/errors.js';
import { normalizeOrderCode, normalizeWaNumber } from '../utils/phone.js';

/**
 * Formats an integer sequence (1 -> #A01, 99 -> #A99, 100 -> #B01, ...).
 */
function formatSequenceCode(seq) {
  const zeroBased = seq - 1;
  const letterIndex = Math.floor(zeroBased / 99);
  const numberPart = (zeroBased % 99) + 1;

  let prefix = '';
  let n = letterIndex;
  do {
    prefix = String.fromCharCode(65 + (n % 26)) + prefix;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);

  return `#${prefix}${String(numberPart).padStart(2, '0')}`;
}

function generateUniqueOrderCode(db) {
  const row = db.prepare('SELECT COALESCE(MAX(id), 0) AS maxId FROM orders').get();
  let seq = row.maxId + 1;
  const existsStmt = db.prepare('SELECT 1 FROM orders WHERE order_code = ?');

  while (true) {
    const candidate = formatSequenceCode(seq);
    if (!existsStmt.get(candidate)) {
      return candidate;
    }
    seq += 1;
  }
}

function hydrateOrder(db, orderRow) {
  if (!orderRow) return null;

  const items = db
    .prepare(
      `SELECT id, menu_id, menu_name_snapshot, unit_price_snapshot,
              modifiers_snapshot_json, quantity, notes, subtotal
       FROM order_items
       WHERE order_id = ?
       ORDER BY id ASC`
    )
    .all(orderRow.id)
    .map((item) => ({
      ...item,
      modifiers: JSON.parse(item.modifiers_snapshot_json || '[]'),
    }));

  let customer = null;
  if (orderRow.customer_id) {
    customer = db
      .prepare('SELECT id, wa_number, stamps_count FROM customers WHERE id = ?')
      .get(orderRow.customer_id);
  }

  return {
    id: orderRow.id,
    order_code: orderRow.order_code,
    table_number: orderRow.table_number,
    status: orderRow.status,
    payment_method: orderRow.payment_method,
    payment_proof_url: orderRow.payment_proof_url,
    total_price: orderRow.total_price,
    created_at: orderRow.created_at,
    updated_at: orderRow.updated_at,
    customer: customer
      ? {
          id: customer.id,
          wa_number: customer.wa_number,
          stamps_count: customer.stamps_count,
        }
      : null,
    items,
  };
}

/**
 * Creates an order with strict server-side pricing, stock & modifier validation,
 * and atomic persistence inside a SQLite transaction.
 */
export function createOrder(db, payload) {
  const {
    table_number = null,
    wa_number = null,
    payment_method = 'cashier',
    payment_proof_url = null,
    items = [],
  } = payload ?? {};

  if (!Array.isArray(items) || items.length === 0) {
    throw new AppError(400, 'Keranjang pesanan tidak boleh kosong.', 'EMPTY_ITEMS');
  }

  if (!['cashier', 'qris'].includes(payment_method)) {
    throw new AppError(
      400,
      'Metode pembayaran harus "cashier" atau "qris".',
      'INVALID_PAYMENT_METHOD'
    );
  }

  if (payment_method === 'qris' && !payment_proof_url) {
    throw new AppError(
      400,
      'Mohon unggah bukti transfer QRIS terlebih dahulu.',
      'PAYMENT_PROOF_REQUIRED'
    );
  }

  const normalizedWa = normalizeWaNumber(wa_number);
  const cleanedTable =
    table_number !== null && table_number !== undefined && String(table_number).trim()
      ? String(table_number).trim().slice(0, 20)
      : null;

  const findMenuStmt = db.prepare(
    'SELECT id, name, base_price, is_available FROM menus WHERE id = ?'
  );
  const findModifiersByMenuStmt = db.prepare(
    'SELECT id, group_name, name, extra_price, is_required FROM modifiers WHERE menu_id = ?'
  );
  const upsertCustomerStmt = db.prepare(`
    INSERT INTO customers (wa_number, stamps_count)
    VALUES (?, 0)
    ON CONFLICT(wa_number) DO UPDATE SET updated_at = datetime('now')
  `);
  const findCustomerByWaStmt = db.prepare('SELECT id FROM customers WHERE wa_number = ?');
  const insertOrderStmt = db.prepare(`
    INSERT INTO orders (
      order_code, table_number, customer_id, status,
      payment_method, payment_proof_url, total_price
    )
    VALUES (@order_code, @table_number, @customer_id, 'pending_payment',
            @payment_method, @payment_proof_url, @total_price)
  `);
  const insertOrderItemStmt = db.prepare(`
    INSERT INTO order_items (
      order_id, menu_id, menu_name_snapshot, unit_price_snapshot,
      modifiers_snapshot_json, quantity, notes, subtotal
    )
    VALUES (@order_id, @menu_id, @menu_name_snapshot, @unit_price_snapshot,
            @modifiers_snapshot_json, @quantity, @notes, @subtotal)
  `);

  const runTransaction = db.transaction(() => {
    const computedItems = [];
    let grandTotal = 0;

    for (const rawItem of items) {
      const menuId = Number(rawItem?.menu_id);
      const quantity = Number(rawItem?.quantity);

      if (!Number.isInteger(menuId) || menuId <= 0) {
        throw new AppError(400, 'ID menu pada item tidak valid.', 'INVALID_MENU_ID');
      }
      if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 99) {
        throw new AppError(400, 'Jumlah item harus antara 1 sampai 99.', 'INVALID_QUANTITY');
      }

      const menu = findMenuStmt.get(menuId);
      if (!menu) {
        throw new AppError(404, `Menu dengan ID ${menuId} tidak ditemukan.`, 'MENU_NOT_FOUND');
      }
      if (!menu.is_available) {
        throw new AppError(
          409,
          `Maaf, stok "${menu.name}" sedang habis.`,
          'MENU_UNAVAILABLE'
        );
      }

      const menuModifiers = findModifiersByMenuStmt.all(menu.id);
      const modifierMap = new Map(menuModifiers.map((m) => [m.id, m]));

      const rawModIds = Array.isArray(rawItem?.modifier_ids) ? rawItem.modifier_ids : [];
      const uniqueModIds = [...new Set(rawModIds.map(Number))];

      const selectedModifiers = [];
      for (const modId of uniqueModIds) {
        const mod = modifierMap.get(modId);
        if (!mod) {
          throw new AppError(
            400,
            `Modifier tidak valid untuk menu "${menu.name}".`,
            'INVALID_MODIFIER'
          );
        }
        selectedModifiers.push(mod);
      }

      // Enforce required modifier groups (must choose exactly 1 per required group)
      const requiredGroups = new Set(
        menuModifiers.filter((m) => m.is_required === 1).map((m) => m.group_name)
      );
      for (const groupName of requiredGroups) {
        const pickedInGroup = selectedModifiers.filter((m) => m.group_name === groupName);
        if (pickedInGroup.length === 0) {
          throw new AppError(
            400,
            `Pilihan wajib "${groupName}" belum dipilih untuk menu "${menu.name}".`,
            'REQUIRED_MODIFIER_MISSING'
          );
        }
        if (pickedInGroup.length > 1) {
          throw new AppError(
            400,
            `Pilihan "${groupName}" untuk menu "${menu.name}" hanya boleh dipilih satu.`,
            'MULTIPLE_REQUIRED_MODIFIER'
          );
        }
      }

      const modifiersExtra = selectedModifiers.reduce((sum, m) => sum + m.extra_price, 0);
      const unitPrice = menu.base_price + modifiersExtra;
      const subtotal = unitPrice * quantity;
      grandTotal += subtotal;

      computedItems.push({
        menu_id: menu.id,
        menu_name_snapshot: menu.name,
        unit_price_snapshot: unitPrice,
        modifiers_snapshot_json: JSON.stringify(
          selectedModifiers.map((m) => ({
            id: m.id,
            group_name: m.group_name,
            name: m.name,
            extra_price: m.extra_price,
          }))
        ),
        quantity,
        notes: String(rawItem?.notes ?? '').trim().slice(0, 200),
        subtotal,
      });
    }

    let customerId = null;
    if (normalizedWa) {
      upsertCustomerStmt.run(normalizedWa);
      customerId = findCustomerByWaStmt.get(normalizedWa).id;
    }

    const orderCode = generateUniqueOrderCode(db);
    const orderResult = insertOrderStmt.run({
      order_code: orderCode,
      table_number: cleanedTable,
      customer_id: customerId,
      payment_method,
      payment_proof_url: payment_proof_url || null,
      total_price: grandTotal,
    });

    const orderId = Number(orderResult.lastInsertRowid);
    for (const item of computedItems) {
      insertOrderItemStmt.run({
        order_id: orderId,
        ...item,
      });
    }

    const createdRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    return hydrateOrder(db, createdRow);
  });

  return runTransaction();
}

export function getOrderByCode(db, rawCode) {
  const code = normalizeOrderCode(rawCode);
  if (!code) {
    throw new AppError(400, 'Kode pesanan tidak valid.', 'INVALID_ORDER_CODE');
  }
  const orderRow = db.prepare('SELECT * FROM orders WHERE order_code = ?').get(code);
  if (!orderRow) {
    throw new AppError(404, `Pesanan ${code} tidak ditemukan.`, 'ORDER_NOT_FOUND');
  }
  return hydrateOrder(db, orderRow);
}

export function getCashierOrders(db, statusFilter = 'active') {
  let rows;
  if (statusFilter === 'active') {
    rows = db
      .prepare(
        `SELECT * FROM orders
         WHERE status IN ('pending_payment', 'preparing')
         ORDER BY created_at ASC, id ASC`
      )
      .all();
  } else if (statusFilter === 'ready') {
    rows = db
      .prepare(
        `SELECT * FROM orders
         WHERE status = 'ready'
         ORDER BY updated_at DESC, id DESC
         LIMIT 30`
      )
      .all();
  } else if (statusFilter === 'all') {
    rows = db
      .prepare('SELECT * FROM orders ORDER BY created_at DESC, id DESC LIMIT 50')
      .all();
  } else {
    throw new AppError(
      400,
      'Parameter status tidak dikenal. Gunakan active, ready, atau all.',
      'INVALID_STATUS_FILTER'
    );
  }

  return rows.map((row) => hydrateOrder(db, row));
}

/**
 * Atomically transitions `pending_payment` -> `preparing` AND increments customer's
 * stamp count by +1. Guards against double-confirm & race with auto-cancel cron.
 */
export function confirmOrder(db, orderId) {
  const id = Number(orderId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(400, 'ID pesanan tidak valid.', 'INVALID_ORDER_ID');
  }

  const runTransaction = db.transaction(() => {
    const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    if (!existing) {
      throw new AppError(404, 'Pesanan tidak ditemukan.', 'ORDER_NOT_FOUND');
    }

    const updateRes = db
      .prepare(
        `UPDATE orders
         SET status = 'preparing', updated_at = datetime('now')
         WHERE id = ? AND status = 'pending_payment'`
      )
      .run(id);

    if (updateRes.changes === 0) {
      throw new AppError(
        409,
        `Pesanan ${existing.order_code} sudah berstatus "${existing.status}" dan tidak bisa dikonfirmasi lagi.`,
        'INVALID_ORDER_TRANSITION'
      );
    }

    if (existing.customer_id) {
      db.prepare(
        `UPDATE customers
         SET stamps_count = stamps_count + 1, updated_at = datetime('now')
         WHERE id = ?`
      ).run(existing.customer_id);
    }

    const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    return hydrateOrder(db, updated);
  });

  return runTransaction();
}

export function markOrderReady(db, orderId) {
  const id = Number(orderId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(400, 'ID pesanan tidak valid.', 'INVALID_ORDER_ID');
  }

  const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!existing) {
    throw new AppError(404, 'Pesanan tidak ditemukan.', 'ORDER_NOT_FOUND');
  }

  const res = db
    .prepare(
      `UPDATE orders
       SET status = 'ready', updated_at = datetime('now')
       WHERE id = ? AND status = 'preparing'`
    )
    .run(id);

  if (res.changes === 0) {
    throw new AppError(
      409,
      `Pesanan ${existing.order_code} harus berstatus "preparing" sebelum ditandai siap.`,
      'INVALID_ORDER_TRANSITION'
    );
  }

  return hydrateOrder(db, db.prepare('SELECT * FROM orders WHERE id = ?').get(id));
}

export function cancelOrder(db, orderId) {
  const id = Number(orderId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(400, 'ID pesanan tidak valid.', 'INVALID_ORDER_ID');
  }

  const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!existing) {
    throw new AppError(404, 'Pesanan tidak ditemukan.', 'ORDER_NOT_FOUND');
  }

  const res = db
    .prepare(
      `UPDATE orders
       SET status = 'cancelled', updated_at = datetime('now')
       WHERE id = ? AND status IN ('pending_payment', 'preparing')`
    )
    .run(id);

  if (res.changes === 0) {
    throw new AppError(
      409,
      `Pesanan ${existing.order_code} sudah berstatus "${existing.status}" dan tidak bisa dibatalkan.`,
      'INVALID_ORDER_TRANSITION'
    );
  }

  return hydrateOrder(db, db.prepare('SELECT * FROM orders WHERE id = ?').get(id));
}

/**
 * Auto-cancels `pending_payment` orders older than `expireMinutes`.
 * Returns array of hydrated cancelled orders for real-time notification.
 */
export function cancelExpiredOrders(db, expireMinutes = 15) {
  const minutes = Math.max(1, Number(expireMinutes) || 15);
  const modifierExpr = `-${minutes} minutes`;

  const runTransaction = db.transaction(() => {
    const expiredIds = db
      .prepare(
        `SELECT id FROM orders
         WHERE status = 'pending_payment'
           AND created_at <= datetime('now', ?)`
      )
      .all(modifierExpr)
      .map((row) => row.id);

    if (expiredIds.length === 0) return [];

    const cancelStmt = db.prepare(
      `UPDATE orders
       SET status = 'cancelled', updated_at = datetime('now')
       WHERE id = ? AND status = 'pending_payment'`
    );
    const getOrderStmt = db.prepare('SELECT * FROM orders WHERE id = ?');

    const cancelledOrders = [];
    for (const id of expiredIds) {
      const result = cancelStmt.run(id);
      if (result.changes > 0) {
        cancelledOrders.push(hydrateOrder(db, getOrderStmt.get(id)));
      }
    }
    return cancelledOrders;
  });

  return runTransaction();
}
