import {
  escapeHtml,
  formatMinutesAgo,
  formatRupiah,
  formatTimeWib,
  getElapsedMinutes,
} from './format.js';

const SESSION_PIN_TOKEN = 'warkop_cashier_token';

const state = {
  orders: new Map(), // id -> order
  soundEnabled: true,
  wakeLockSentinel: null,
  wakeLockWanted: false,
  cashierToken: sessionStorage.getItem(SESSION_PIN_TOKEN) || null,
  catalog: null,
};

// DOM elements
const elConnDot = document.getElementById('conn-dot');
const elConnLabel = document.getElementById('conn-label');
const elClockLabel = document.getElementById('clock-label');
const elColPending = document.getElementById('col-pending');
const elColPreparing = document.getElementById('col-preparing');
const elCountPending = document.getElementById('count-pending');
const elCountPreparing = document.getElementById('count-preparing');
const elBtnSound = document.getElementById('btn-sound-toggle');
const elBtnWakeLock = document.getElementById('btn-wakelock-toggle');
const elToast = document.getElementById('cashier-toast');
const elChimeAudio = document.getElementById('chime-audio');

// Modals
const elPinModal = document.getElementById('pin-modal');
const elInputPin = document.getElementById('input-pin');
const elPinError = document.getElementById('pin-error');
const elMenuManagerModal = document.getElementById('menu-manager-modal');
const elMenuManagerList = document.getElementById('menu-manager-list');
const elHistoryModal = document.getElementById('history-modal');
const elHistoryList = document.getElementById('history-list');
const elProofModal = document.getElementById('proof-modal');
const elProofModalTitle = document.getElementById('proof-modal-title');
const elProofModalImg = document.getElementById('proof-modal-img');

const socket = window.io();

let toastTimer = null;
function showToast(message, variant = 'default') {
  clearTimeout(toastTimer);
  elToast.textContent = message;
  elToast.className =
    'fixed bottom-5 right-5 z-50 px-4 py-3 rounded-lg border border-espresso retro-shadow-sm text-sm font-semibold text-cream ' +
    (variant === 'error' ? 'bg-brick' : variant === 'success' ? 'bg-mahogany' : 'bg-espresso');
  toastTimer = setTimeout(() => elToast.classList.add('hidden'), 3200);
}

// --- AUDIO NOTIFICATION (HTML5 Audio + Web Audio fallback) ---
function playChime() {
  if (!state.soundEnabled) return;
  try {
    elChimeAudio.currentTime = 0;
    const playPromise = elChimeAudio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => playWebAudioFallback());
    }
  } catch {
    playWebAudioFallback();
  }
}

function playWebAudioFallback() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [660, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.18, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.26);
    });
  } catch {
    // Browser blocked audio before user gesture
  }
}

// --- SCREEN WAKE LOCK API ---
function updateWakeLockButton() {
  const active = Boolean(state.wakeLockSentinel);
  elBtnWakeLock.textContent = active ? 'Layar Tetap Nyala: Aktif' : 'Layar Tetap Nyala: Off';
  elBtnWakeLock.className =
    'px-3 py-1.5 rounded-md border text-xs font-bold transition ' +
    (active
      ? 'border-espresso bg-cream text-espresso'
      : 'border-paper/25 bg-espresso/30 hover:bg-espresso/55 text-cream');
}

async function acquireWakeLock(silent = false) {
  if (!('wakeLock' in navigator)) {
    if (!silent) showToast('Browser ini belum mendukung Screen Wake Lock API.', 'error');
    return;
  }
  try {
    state.wakeLockSentinel = await navigator.wakeLock.request('screen');
    state.wakeLockWanted = true;
    state.wakeLockSentinel.addEventListener('release', () => {
      state.wakeLockSentinel = null;
      updateWakeLockButton();
    });
    updateWakeLockButton();
    if (!silent) showToast('Layar tablet dijaga tetap menyala', 'success');
  } catch {
    if (!silent) showToast('Wake Lock membutuhkan HTTPS atau interaksi layar.', 'error');
  }
}

async function releaseWakeLock() {
  state.wakeLockWanted = false;
  if (state.wakeLockSentinel) {
    await state.wakeLockSentinel.release();
    state.wakeLockSentinel = null;
  }
  updateWakeLockButton();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.wakeLockWanted && !state.wakeLockSentinel) {
    acquireWakeLock(true);
  }
});

// --- RENDER RETRO KITCHEN TICKET RAIL ---
function renderOrderCard(order) {
  const elapsedMin = getElapsedMinutes(order.created_at);
  const nearExpiry = order.status === 'pending_payment' && elapsedMin >= 10;
  const spineClass =
    order.status === 'preparing'
      ? 'border-l-mahogany'
      : nearExpiry
        ? 'border-l-brick'
        : 'border-l-ochre';

  const itemsHtml = (order.items || [])
    .map((item) => {
      const mods = (item.modifiers || []).map((m) => m.name).join(', ');
      return `
        <li class="leading-snug">
          <div class="flex items-baseline gap-2">
            <span class="font-display text-base font-extrabold text-espresso tabular-nums shrink-0">${item.quantity}x</span>
            <span class="text-[15px] font-bold text-espresso">${escapeHtml(item.menu_name_snapshot)}</span>
          </div>
          ${mods ? `<div class="text-xs text-sepia pl-7 mt-0.5">${escapeHtml(mods)}</div>` : ''}
          ${
            item.notes
              ? `<div class="text-xs text-brick font-semibold pl-7 mt-0.5">Catatan: ${escapeHtml(item.notes)}</div>`
              : ''
          }
        </li>
      `;
    })
    .join('');

  const proofButton = order.payment_proof_url
    ? `
      <button
        type="button"
        data-proof-url="${escapeHtml(order.payment_proof_url)}"
        data-proof-code="${escapeHtml(order.order_code)}"
        class="px-2.5 py-0.5 rounded-sm border border-espresso bg-ochre-tint text-espresso text-xs font-bold hover:bg-ochre transition"
      >
        Lihat Bukti QRIS
      </button>
    `
    : '';

  const actionsHtml =
    order.status === 'pending_payment'
      ? `
        <div class="grid grid-cols-3 gap-2 pt-3 border-t border-dashed border-rule">
          <button
            type="button"
            data-action="cancel"
            data-order-id="${order.id}"
            class="py-2.5 px-3 rounded-md border border-brick/50 bg-brick-tint text-brick font-bold text-xs hover:bg-brick hover:text-cream transition"
          >
            Batal
          </button>
          <button
            type="button"
            data-action="confirm"
            data-order-id="${order.id}"
            class="col-span-2 py-2.5 px-3 rounded-md border-2 border-espresso bg-mahogany hover:bg-mahogany-dark text-cream font-bold text-sm retro-shadow-sm retro-btn-press transition"
          >
            Lunas & Masak
          </button>
        </div>
      `
      : `
        <div class="grid grid-cols-3 gap-2 pt-3 border-t border-dashed border-rule">
          <button
            type="button"
            data-action="cancel"
            data-order-id="${order.id}"
            class="py-2.5 px-3 rounded-md border border-rule bg-paper text-sepia font-bold text-xs hover:text-brick hover:border-brick transition"
          >
            Batal
          </button>
          <button
            type="button"
            data-action="ready"
            data-order-id="${order.id}"
            class="col-span-2 py-2.5 px-3 rounded-md border-2 border-espresso bg-ochre hover:brightness-95 text-espresso font-extrabold text-sm retro-shadow-sm retro-btn-press transition"
          >
            Selesai & Panggil
          </button>
        </div>
      `;

  return `
    <article class="animate-ticket bg-cream border-2 border-espresso border-l-[6px] ${spineClass} rounded-md p-4 retro-shadow-sm space-y-3">
      <div class="flex items-start justify-between gap-2 pb-2.5 border-b border-dashed border-rule">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="font-display text-2xl font-extrabold text-espresso tabular-nums leading-none">${escapeHtml(order.order_code)}</span>
          <span class="px-2 py-0.5 rounded-sm bg-espresso text-cream text-xs font-bold">
            ${order.table_number ? `Meja ${escapeHtml(order.table_number)}` : 'Takeaway'}
          </span>
          <span class="px-2 py-0.5 rounded-sm bg-kraft border border-rule text-espresso text-xs font-bold">
            ${order.payment_method === 'qris' ? 'QRIS' : 'Kasir'}
          </span>
          ${proofButton}
        </div>
        <div class="text-right shrink-0">
          <div class="text-xs font-bold ${nearExpiry ? 'text-brick' : 'text-sepia'}">
            ${formatMinutesAgo(order.created_at)}
          </div>
          <div class="text-[11px] text-sepia tabular-nums">${formatTimeWib(order.created_at)}</div>
        </div>
      </div>

      <ul class="space-y-2">${itemsHtml}</ul>

      <div class="flex items-baseline justify-between text-xs pt-1">
        <span class="text-sepia">
          ${
            order.customer
              ? `WA +${escapeHtml(order.customer.wa_number)} (${order.customer.stamps_count} stempel)`
              : 'Tanpa kartu stempel'
          }
        </span>
        <span class="font-display text-lg font-extrabold text-mahogany tabular-nums">${formatRupiah(order.total_price)}</span>
      </div>

      ${actionsHtml}
    </article>
  `;
}

function renderDashboard() {
  const all = [...state.orders.values()].sort((a, b) => a.id - b.id);
  const pending = all.filter((o) => o.status === 'pending_payment');
  const preparing = all.filter((o) => o.status === 'preparing');

  elCountPending.textContent = String(pending.length);
  elCountPreparing.textContent = String(preparing.length);

  elColPending.innerHTML = pending.length
    ? pending.map(renderOrderCard).join('')
    : '<div class="py-16 text-center text-sm text-sepia">Belum ada antrean menunggu pembayaran.</div>';

  elColPreparing.innerHTML = preparing.length
    ? preparing.map(renderOrderCard).join('')
    : '<div class="py-16 text-center text-sm text-sepia">Belum ada pesanan yang sedang diracik.</div>';
}

async function fetchActiveOrders() {
  const res = await fetch('/api/cashier/orders?status=active');
  if (!res.ok) throw new Error('Daftar pesanan belum dapat dimuat.');
  const data = await res.json();
  state.orders.clear();
  for (const order of data.orders) {
    state.orders.set(order.id, order);
  }
  renderDashboard();
}

async function handleOrderAction(orderId, action, buttonEl) {
  if (action === 'cancel' && !window.confirm('Batalkan pesanan ini?')) {
    return;
  }

  buttonEl.disabled = true;
  try {
    const res = await fetch(`/api/cashier/orders/${orderId}/${action}`, {
      method: 'PATCH',
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Status pesanan gagal diperbarui.');

    if (['pending_payment', 'preparing'].includes(data.status)) {
      state.orders.set(data.id, data);
    } else {
      state.orders.delete(data.id);
    }
    renderDashboard();

    if (action === 'confirm') {
      const stampInfo = data.customer
        ? ` (+1 stempel, total ${data.customer.stamps_count})`
        : '';
      showToast(`${data.order_code} lunas dan masuk dapur${stampInfo}`, 'success');
    } else if (action === 'ready') {
      showToast(`${data.order_code} siap diambil`, 'success');
    } else {
      showToast(`${data.order_code} dibatalkan`, 'default');
    }
  } catch (err) {
    showToast(err.message, 'error');
    await fetchActiveOrders();
  } finally {
    buttonEl.disabled = false;
  }
}

// --- SCREEN 6: PIN & MENU STOCK/PRICE MANAGER ---
function openPinModal() {
  elInputPin.value = '';
  elPinError.classList.add('hidden');
  elPinModal.classList.remove('hidden');
  setTimeout(() => elInputPin.focus(), 50);
}

function closePinModal() {
  elPinModal.classList.add('hidden');
}

async function submitPin() {
  const pin = elInputPin.value.trim();
  if (!/^\d{4}$/.test(pin)) {
    elPinError.textContent = 'PIN harus 4 digit angka.';
    elPinError.classList.remove('hidden');
    return;
  }

  try {
    const res = await fetch('/api/cashier/verify-pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'PIN salah.');

    state.cashierToken = data.token;
    sessionStorage.setItem(SESSION_PIN_TOKEN, data.token);
    closePinModal();
    await openMenuManager();
  } catch (err) {
    elPinError.textContent = err.message;
    elPinError.classList.remove('hidden');
    elInputPin.value = '';
  }
}

async function openMenuManager() {
  const res = await fetch('/api/menus');
  if (!res.ok) {
    showToast('Daftar menu gagal dimuat.', 'error');
    return;
  }
  state.catalog = await res.json();
  renderMenuManager();
  elMenuManagerModal.classList.remove('hidden');
}

function renderMenuManager() {
  if (!state.catalog) return;
  elMenuManagerList.innerHTML = state.catalog.categories
    .map((cat) => {
      const rows = cat.menus
        .map(
          (menu) => `
          <div class="flex flex-wrap items-center justify-between gap-3 py-3">
            <div class="min-w-0 flex-1">
              <div class="text-sm font-bold text-espresso">${escapeHtml(menu.name)}</div>
              <div class="text-xs ${menu.is_available ? 'text-mahogany' : 'text-brick'} font-medium">
                ${menu.is_available ? 'Tersedia di menu' : 'Ditandai habis'}
              </div>
            </div>
            <div class="flex items-center gap-2">
              <div class="flex items-center border border-espresso/40 rounded-md bg-paper overflow-hidden">
                <span class="px-2 text-xs font-bold text-sepia">Rp</span>
                <input
                  type="number"
                  min="0"
                  step="500"
                  value="${menu.base_price}"
                  data-price-input="${menu.id}"
                  class="w-24 py-1.5 pr-2 text-sm font-bold text-espresso tabular-nums bg-transparent focus:outline-none"
                />
              </div>
              <button
                type="button"
                data-save-price="${menu.id}"
                class="px-3 py-1.5 rounded-md border border-espresso bg-mahogany text-cream text-xs font-bold hover:bg-mahogany-dark"
              >
                Simpan
              </button>
              <button
                type="button"
                data-toggle-avail="${menu.id}"
                data-current-avail="${menu.is_available ? '1' : '0'}"
                class="px-3 py-1.5 rounded-md border text-xs font-bold transition ${
                  menu.is_available
                    ? 'bg-mahogany-tint border-mahogany/40 text-espresso'
                    : 'bg-brick-tint border-brick/40 text-brick'
                }"
              >
                ${menu.is_available ? 'Tersedia' : 'Habis'}
              </button>
            </div>
          </div>
        `
        )
        .join('');

      return `
        <div>
          <h4 class="font-display text-sm font-extrabold text-espresso pb-1.5 border-b-2 border-espresso">${escapeHtml(cat.name)}</h4>
          <div class="divide-y divide-rule">${rows}</div>
        </div>
      `;
    })
    .join('');
}

async function patchMenu(menuId, body) {
  const res = await fetch(`/api/cashier/menus/${menuId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'x-cashier-token': state.cashierToken || '',
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();

  if (res.status === 401) {
    state.cashierToken = null;
    sessionStorage.removeItem(SESSION_PIN_TOKEN);
    elMenuManagerModal.classList.add('hidden');
    openPinModal();
    showToast('Sesi PIN berakhir. Masukkan PIN lagi.', 'error');
    return;
  }
  if (!res.ok) {
    showToast(data.error || 'Menu gagal diperbarui.', 'error');
    return;
  }

  showToast(`${data.name} diperbarui`, 'success');
  await openMenuManager();
}

async function openReadyHistory() {
  const res = await fetch('/api/cashier/orders?status=ready');
  const data = await res.json();
  const orders = data.orders || [];

  elHistoryList.innerHTML = orders.length
    ? orders
        .map(
          (o) => `
          <div class="py-3.5 flex items-center justify-between gap-3">
            <div>
              <div class="flex items-center gap-2">
                <span class="font-display text-base font-extrabold text-espresso tabular-nums">${escapeHtml(o.order_code)}</span>
                <span class="text-xs font-semibold text-sepia">${o.table_number ? `Meja ${escapeHtml(o.table_number)}` : 'Takeaway'}</span>
              </div>
              <div class="text-xs text-sepia mt-0.5">
                ${(o.items || []).map((i) => `${i.quantity}x ${escapeHtml(i.menu_name_snapshot)}`).join(', ')}
              </div>
            </div>
            <div class="text-right shrink-0">
              <div class="text-sm font-extrabold text-mahogany tabular-nums">${formatRupiah(o.total_price)}</div>
              <div class="text-[11px] text-sepia tabular-nums">${formatTimeWib(o.updated_at)}</div>
            </div>
          </div>
        `
        )
        .join('')
    : '<div class="py-12 text-center text-sm text-sepia">Belum ada pesanan selesai hari ini.</div>';

  elHistoryModal.classList.remove('hidden');
}

// --- EVENT LISTENERS ---
document.body.addEventListener('click', (e) => {
  const actionBtn = e.target.closest('button[data-action]');
  if (actionBtn) {
    handleOrderAction(Number(actionBtn.dataset.orderId), actionBtn.dataset.action, actionBtn);
    return;
  }

  const proofBtn = e.target.closest('button[data-proof-url]');
  if (proofBtn) {
    elProofModalTitle.textContent = `Bukti Transfer QRIS ${proofBtn.dataset.proofCode}`;
    elProofModalImg.src = proofBtn.dataset.proofUrl;
    elProofModal.classList.remove('hidden');
  }
});

elBtnSound.addEventListener('click', () => {
  state.soundEnabled = !state.soundEnabled;
  elBtnSound.textContent = state.soundEnabled ? 'Suara: Aktif' : 'Suara: Bisu';
  if (state.soundEnabled) {
    playChime();
    showToast('Notifikasi suara aktif', 'success');
  }
});

elBtnWakeLock.addEventListener('click', () => {
  if (state.wakeLockSentinel) {
    releaseWakeLock();
  } else {
    acquireWakeLock(false);
  }
});

document.getElementById('btn-manage-menu').addEventListener('click', () => {
  if (state.cashierToken) {
    openMenuManager();
  } else {
    openPinModal();
  }
});

document.getElementById('btn-close-pin').addEventListener('click', closePinModal);
document.getElementById('btn-submit-pin').addEventListener('click', submitPin);
elInputPin.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') submitPin();
});
elPinModal.addEventListener('click', (e) => {
  const keyBtn = e.target.closest('button[data-pin-key]');
  if (!keyBtn) return;
  const key = keyBtn.dataset.pinKey;
  if (key === 'clear') {
    elInputPin.value = '';
  } else if (elInputPin.value.length < 4) {
    elInputPin.value += key;
  }
  elPinError.classList.add('hidden');
});

document.getElementById('btn-close-menu-manager').addEventListener('click', () => {
  elMenuManagerModal.classList.add('hidden');
});
document.getElementById('btn-lock-pin').addEventListener('click', () => {
  state.cashierToken = null;
  sessionStorage.removeItem(SESSION_PIN_TOKEN);
  elMenuManagerModal.classList.add('hidden');
  showToast('Panel stok & harga dikunci kembali');
});

elMenuManagerList.addEventListener('click', (e) => {
  const saveBtn = e.target.closest('button[data-save-price]');
  if (saveBtn) {
    const id = Number(saveBtn.dataset.savePrice);
    const input = elMenuManagerList.querySelector(`input[data-price-input="${id}"]`);
    const base_price = Number(input?.value);
    patchMenu(id, { base_price });
    return;
  }

  const toggleBtn = e.target.closest('button[data-toggle-avail]');
  if (toggleBtn) {
    const id = Number(toggleBtn.dataset.toggleAvail);
    const nextAvail = toggleBtn.dataset.currentAvail !== '1';
    patchMenu(id, { is_available: nextAvail });
  }
});

document.getElementById('btn-ready-history').addEventListener('click', openReadyHistory);
document.getElementById('btn-close-history').addEventListener('click', () => {
  elHistoryModal.classList.add('hidden');
});
document.getElementById('btn-close-proof').addEventListener('click', () => {
  elProofModal.classList.add('hidden');
});
elProofModal.addEventListener('click', (e) => {
  if (e.target === elProofModal) elProofModal.classList.add('hidden');
});

// --- SOCKET.IO REAL-TIME ---
socket.on('connect', () => {
  socket.emit('join_cashier');
  elConnDot.className = 'w-2 h-2 rounded-full bg-ochre';
  elConnLabel.textContent = 'Terhubung';
  fetchActiveOrders().catch(() => {});
});

socket.on('disconnect', () => {
  elConnDot.className = 'w-2 h-2 rounded-full bg-brick';
  elConnLabel.textContent = 'Terputus';
});

socket.on('new_order', (order) => {
  state.orders.set(order.id, order);
  renderDashboard();
  playChime();
  showToast(
    `Pesanan masuk ${order.order_code} (${order.table_number ? `Meja ${order.table_number}` : 'Takeaway'})`,
    'success'
  );
});

socket.on('order_updated', (order) => {
  if (['pending_payment', 'preparing'].includes(order.status)) {
    state.orders.set(order.id, order);
  } else {
    state.orders.delete(order.id);
  }
  renderDashboard();
});

function updateClock() {
  elClockLabel.textContent = new Date().toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  });
}
updateClock();
setInterval(() => {
  updateClock();
  renderDashboard();
}, 30000);

fetchActiveOrders().catch((err) => showToast(err.message, 'error'));
