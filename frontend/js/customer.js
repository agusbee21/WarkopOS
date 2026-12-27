import { escapeHtml, formatRupiah } from './format.js';
import { compressImageFile } from './imageCompress.js';

const STORAGE_ACTIVE_ORDER = 'warkop_active_order_code';
const STORAGE_WA_NUMBER = 'warkop_customer_wa';

const params = new URLSearchParams(window.location.search);
const tableNumber = params.get('meja')?.trim() || null;
const isDineIn = Boolean(tableNumber);

const state = {
  store: { store_name: 'Warkop Seduh Nusantara', store_wa_number: '6281234567890' },
  categories: [],
  menusById: new Map(),
  activeCategoryId: null,
  cart: [],
  modalMenu: null,
  modalQty: 1,
  qrisProofUrl: null,
  isUploadingQris: false,
  activeOrder: null,
  joinedOrderRoom: null,
};

// DOM references
const elStoreName = document.getElementById('store-name');
const elModeSubtitle = document.getElementById('mode-subtitle');
const elContextBadge = document.getElementById('context-badge');
const elCategoryTabs = document.getElementById('category-tabs');
const elMenuContainer = document.getElementById('menu-container');
const elScreenMenu = document.getElementById('screen-menu');
const elScreenCheckout = document.getElementById('screen-checkout');
const elScreenStatus = document.getElementById('screen-status');
const elStickyCartBar = document.getElementById('sticky-cart-bar');
const elCartCountPill = document.getElementById('cart-count-pill');
const elCartTotalLabel = document.getElementById('cart-total-label');
const elBtnActiveOrder = document.getElementById('btn-active-order');
const elToast = document.getElementById('toast');

// Modal references
const elModifierModal = document.getElementById('modifier-modal');
const elModalMenuName = document.getElementById('modal-menu-name');
const elModalMenuDesc = document.getElementById('modal-menu-desc');
const elModalMenuBasePrice = document.getElementById('modal-menu-base-price');
const elModalModifiersBody = document.getElementById('modal-modifiers-body');
const elModalQtyValue = document.getElementById('modal-qty-value');
const elBtnModalAddCart = document.getElementById('btn-modal-add-cart');
const elModalAddPrice = document.getElementById('modal-add-price');

// Checkout references
const elCheckoutItems = document.getElementById('checkout-items');
const elCheckoutTotal = document.getElementById('checkout-total');
const elCheckoutDineinPanel = document.getElementById('checkout-dinein-panel');
const elCheckoutWaPanel = document.getElementById('checkout-wa-panel');
const elInputWa = document.getElementById('input-wa');
const elQrisUploadBox = document.getElementById('qris-upload-box');
const elInputQrisFile = document.getElementById('input-qris-file');
const elQrisPreviewWrap = document.getElementById('qris-preview-wrap');
const elQrisPreviewImg = document.getElementById('qris-preview-img');
const elQrisCompressInfo = document.getElementById('qris-compress-info');
const elBtnSubmitOrder = document.getElementById('btn-submit-order');
const elBtnSubmitTotal = document.getElementById('btn-submit-total');

// Status references
const elStatusOrderCode = document.getElementById('status-order-code');
const elStatusTablePill = document.getElementById('status-table-pill');
const elStatusPaymentPill = document.getElementById('status-payment-pill');
const elStatusCancelledBox = document.getElementById('status-cancelled-box');
const elStatusProgressCard = document.getElementById('status-progress-card');
const elStatusInstruction = document.getElementById('status-instruction');
const elStatusItemsList = document.getElementById('status-items-list');
const elStatusTotalPrice = document.getElementById('status-total-price');
const elStampCard = document.getElementById('stamp-card');
const elStampWaLabel = document.getElementById('stamp-wa-label');
const elStampCountBadge = document.getElementById('stamp-count-badge');
const elStampGrid = document.getElementById('stamp-grid');
const elStampFooterText = document.getElementById('stamp-footer-text');

const socket = window.io();

let toastTimer = null;
function showToast(message, variant = 'default') {
  clearTimeout(toastTimer);
  elToast.textContent = message;
  elToast.className =
    'fixed top-24 left-1/2 -translate-x-1/2 z-50 w-[90%] max-w-sm px-4 py-3 rounded-lg border border-espresso retro-shadow-sm text-sm font-semibold text-cream ' +
    (variant === 'error' ? 'bg-brick' : variant === 'success' ? 'bg-mahogany' : 'bg-espresso');
  toastTimer = setTimeout(() => {
    elToast.classList.add('hidden');
  }, 3200);
}

function showScreen(screenName) {
  elScreenMenu.classList.toggle('hidden', screenName !== 'menu');
  elScreenCheckout.classList.toggle('hidden', screenName !== 'checkout');
  elScreenStatus.classList.toggle('hidden', screenName !== 'status');
  elCategoryTabs.classList.toggle('hidden', screenName !== 'menu');
  updateCartBarVisibility(screenName);
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function updateCartBarVisibility(currentScreen = null) {
  const isMenuVisible =
    currentScreen === 'menu' ||
    (currentScreen === null && !elScreenMenu.classList.contains('hidden'));
  const totalQty = state.cart.reduce((sum, item) => sum + item.quantity, 0);
  const totalPrice = state.cart.reduce((sum, item) => sum + item.subtotal, 0);

  elCartCountPill.textContent = `${totalQty} item`;
  elCartTotalLabel.textContent = formatRupiah(totalPrice);
  elStickyCartBar.classList.toggle('hidden', !isMenuVisible || totalQty === 0);
}

function initModeHeader() {
  if (isDineIn) {
    elContextBadge.textContent = `Meja ${tableNumber}`;
    elContextBadge.className =
      'px-2.5 py-1 rounded-sm bg-cream text-espresso border border-espresso text-xs font-extrabold tracking-tight';
    elModeSubtitle.textContent = 'Pesan dari meja, bayar di awal';
    elCheckoutDineinPanel.classList.remove('hidden');
    elCheckoutWaPanel.classList.add('hidden');
  } else {
    elContextBadge.textContent = 'Pesan Antar WA';
    elContextBadge.className =
      'px-2.5 py-1 rounded-sm bg-ochre text-espresso border border-espresso text-xs font-extrabold tracking-tight';
    elModeSubtitle.textContent = 'Pesan antar langsung via WhatsApp tanpa potongan';
    elCheckoutDineinPanel.classList.add('hidden');
    elCheckoutWaPanel.classList.remove('hidden');
  }

  const savedWa = localStorage.getItem(STORAGE_WA_NUMBER);
  if (savedWa && elInputWa) {
    elInputWa.value = savedWa;
  }
}

async function fetchCatalog() {
  const res = await fetch('/api/menus');
  if (!res.ok) throw new Error('Daftar menu belum dapat dimuat.');
  const data = await res.json();

  state.store = data.store;
  state.categories = data.categories;
  state.menusById = new Map(data.menus.map((m) => [m.id, m]));
  if (!state.activeCategoryId && state.categories.length > 0) {
    state.activeCategoryId = state.categories[0].id;
  }

  elStoreName.textContent = state.store.store_name;
  document.title = `${state.store.store_name} — Menu & Antrean`;
  renderCategoryTabs();
  renderMenuList();
}

function renderCategoryTabs() {
  elCategoryTabs.innerHTML = state.categories
    .map((cat) => {
      const active = cat.id === state.activeCategoryId;
      return `
        <button
          type="button"
          data-cat-id="${cat.id}"
          class="shrink-0 py-3 text-xs font-bold border-b-2 transition ${
            active
              ? 'border-mahogany text-mahogany'
              : 'border-transparent text-sepia hover:text-espresso'
          }"
        >
          ${escapeHtml(cat.name)}
        </button>
      `;
    })
    .join('');
}

function renderMenuList() {
  elMenuContainer.innerHTML = state.categories
    .map((cat) => {
      const rows = cat.menus
        .map((menu) => {
          const soldOut = !menu.is_available;
          const hasModifiers = menu.modifiers && menu.modifiers.length > 0;
          return `
            <article class="py-3.5 flex items-start justify-between gap-4 ${soldOut ? 'opacity-55' : ''}">
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2 flex-wrap">
                  <h3 class="text-[15px] font-bold text-espresso leading-snug">${escapeHtml(menu.name)}</h3>
                  ${
                    soldOut
                      ? '<span class="px-1.5 py-0.5 rounded-sm bg-brick-tint text-brick border border-brick/40 text-[11px] font-bold">Habis</span>'
                      : ''
                  }
                </div>
                ${
                  menu.description
                    ? `<p class="text-xs text-sepia mt-1 leading-relaxed">${escapeHtml(menu.description)}</p>`
                    : ''
                }
                <div class="mt-2 flex items-center gap-3">
                  <span class="text-sm font-extrabold text-mahogany tabular-nums">${formatRupiah(menu.base_price)}</span>
                  ${
                    hasModifiers && !soldOut
                      ? '<span class="text-[11px] font-medium text-sepia">Pilih varian & topping</span>'
                      : ''
                  }
                </div>
              </div>
              <button
                type="button"
                data-menu-id="${menu.id}"
                ${soldOut ? 'disabled' : ''}
                aria-label="${soldOut ? `${escapeHtml(menu.name)} habis` : `Tambah ${escapeHtml(menu.name)}`}"
                class="shrink-0 mt-1 px-3 py-1.5 rounded-md text-xs font-bold border transition ${
                  soldOut
                    ? 'bg-kraft text-sepia border-rule cursor-not-allowed'
                    : 'bg-cream text-espresso border-espresso hover:bg-mahogany hover:text-cream retro-shadow-sm retro-btn-press'
                }"
              >
                ${soldOut ? 'Habis' : '+ Tambah'}
              </button>
            </article>
          `;
        })
        .join('');

      return `
        <section id="cat-section-${cat.id}" class="scroll-mt-36">
          <div class="pb-2 border-b-2 border-espresso flex items-baseline justify-between">
            <h2 class="font-display text-xl font-extrabold text-espresso tracking-tight">${escapeHtml(cat.name)}</h2>
            <span class="text-xs font-semibold text-sepia tabular-nums">${cat.menus.length} menu</span>
          </div>
          <div class="divide-y divide-rule">${rows}</div>
        </section>
      `;
    })
    .join('');
}

// --- SCREEN 2: MODIFIER BOTTOM SHEET ---
function groupModifiers(modifiers) {
  const groups = new Map();
  for (const mod of modifiers) {
    if (!groups.has(mod.group_name)) {
      groups.set(mod.group_name, {
        group_name: mod.group_name,
        is_required: mod.is_required,
        options: [],
      });
    }
    groups.get(mod.group_name).options.push(mod);
  }
  return [...groups.values()];
}

function openModifierModal(menuId) {
  const menu = state.menusById.get(menuId);
  if (!menu || !menu.is_available) return;

  state.modalMenu = menu;
  state.modalQty = 1;

  elModalMenuName.textContent = menu.name;
  elModalMenuDesc.textContent = menu.description || '';
  elModalMenuBasePrice.textContent = `Harga dasar ${formatRupiah(menu.base_price)}`;
  elModalQtyValue.textContent = '1';

  const groups = groupModifiers(menu.modifiers || []);
  const groupsHtml = groups
    .map((group, gIdx) => {
      const inputType = group.is_required ? 'radio' : 'checkbox';
      const inputName = `mod-group-${gIdx}`;

      const optionsHtml = group.options
        .map((opt, oIdx) => {
          const checked = group.is_required && oIdx === 0 ? 'checked' : '';
          return `
            <label class="flex items-center justify-between gap-3 py-2.5 px-3 rounded-lg border border-rule bg-paper/70 cursor-pointer hover:border-espresso">
              <span class="flex items-center gap-2.5">
                <input
                  type="${inputType}"
                  name="${inputName}"
                  value="${opt.id}"
                  data-extra-price="${opt.extra_price}"
                  data-mod-name="${escapeHtml(opt.name)}"
                  data-group-name="${escapeHtml(group.group_name)}"
                  ${checked}
                  class="accent-mahogany w-4 h-4"
                />
                <span class="text-sm font-medium text-espresso">${escapeHtml(opt.name)}</span>
              </span>
              <span class="text-xs font-bold tabular-nums ${
                opt.extra_price > 0 ? 'text-mahogany' : 'text-sepia'
              }">
                ${opt.extra_price > 0 ? `+${formatRupiah(opt.extra_price)}` : 'Gratis'}
              </span>
            </label>
          `;
        })
        .join('');

      return `
        <fieldset class="space-y-2">
          <div class="flex items-center justify-between">
            <legend class="text-sm font-bold text-espresso">${escapeHtml(group.group_name)}</legend>
            <span class="text-[11px] font-bold px-2 py-0.5 rounded-sm ${
              group.is_required
                ? 'bg-ochre-tint text-espresso border border-ochre/40'
                : 'bg-kraft text-sepia'
            }">
              ${group.is_required ? 'Wajib pilih 1' : 'Opsional'}
            </span>
          </div>
          <div class="space-y-1.5">${optionsHtml}</div>
        </fieldset>
      `;
    })
    .join('');

  const notesHtml = `
    <div class="space-y-1.5">
      <label for="modal-item-notes" class="block text-sm font-bold text-espresso">Catatan dapur</label>
      <input
        id="modal-item-notes"
        type="text"
        maxlength="160"
        placeholder="Contoh: sedikit es, jangan pakai sawi"
        class="w-full px-3.5 py-2.5 rounded-lg border border-espresso/40 bg-paper text-sm focus:border-mahogany"
      />
    </div>
  `;

  elModalModifiersBody.innerHTML = groupsHtml + notesHtml;
  elModifierModal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  recalculateModalPrice();
}

function closeModifierModal() {
  elModifierModal.classList.add('hidden');
  document.body.style.overflow = '';
  state.modalMenu = null;
}

function getSelectedModalModifiers() {
  const checked = elModalModifiersBody.querySelectorAll('input:checked');
  return [...checked].map((input) => ({
    id: Number(input.value),
    name: input.dataset.modName,
    group_name: input.dataset.groupName,
    extra_price: Number(input.dataset.extraPrice) || 0,
  }));
}

function recalculateModalPrice() {
  if (!state.modalMenu) return;
  const selected = getSelectedModalModifiers();
  const extra = selected.reduce((sum, m) => sum + m.extra_price, 0);
  const unitPrice = state.modalMenu.base_price + extra;
  const subtotal = unitPrice * state.modalQty;
  elModalAddPrice.textContent = formatRupiah(subtotal);
}

function addModalSelectionToCart() {
  if (!state.modalMenu) return;
  const selected = getSelectedModalModifiers();
  const notes = document.getElementById('modal-item-notes')?.value.trim() || '';
  const extra = selected.reduce((sum, m) => sum + m.extra_price, 0);
  const unitPrice = state.modalMenu.base_price + extra;
  const modKey = selected
    .map((m) => m.id)
    .sort((a, b) => a - b)
    .join(',');
  const signature = `${state.modalMenu.id}|${modKey}|${notes.toLowerCase()}`;

  const existing = state.cart.find((c) => c.signature === signature);
  if (existing) {
    existing.quantity += state.modalQty;
    existing.subtotal = existing.unitPrice * existing.quantity;
  } else {
    state.cart.push({
      signature,
      menu_id: state.modalMenu.id,
      menu_name: state.modalMenu.name,
      unitPrice,
      modifiers: selected,
      modifier_ids: selected.map((m) => m.id),
      notes,
      quantity: state.modalQty,
      subtotal: unitPrice * state.modalQty,
    });
  }

  closeModifierModal();
  updateCartBarVisibility('menu');
  showToast('Ditambahkan ke keranjang', 'success');
}

// --- SCREEN 3: CHECKOUT ---
function renderCheckout() {
  if (state.cart.length === 0) {
    showScreen('menu');
    return;
  }

  elCheckoutItems.innerHTML = state.cart
    .map((item, idx) => {
      const modsText = item.modifiers.map((m) => m.name).join(', ');
      return `
        <div class="py-3.5 flex items-start justify-between gap-3">
          <div class="min-w-0 flex-1">
            <div class="text-sm font-bold text-espresso">${escapeHtml(item.menu_name)}</div>
            ${modsText ? `<div class="text-xs text-sepia mt-0.5">${escapeHtml(modsText)}</div>` : ''}
            ${
              item.notes
                ? `<div class="text-xs text-mahogany mt-1">Catatan: ${escapeHtml(item.notes)}</div>`
                : ''
            }
            <div class="text-xs font-extrabold text-espresso mt-2 tabular-nums">
              ${formatRupiah(item.subtotal)}
            </div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-cart-dec="${idx}"
              aria-label="Kurangi porsi"
              class="w-8 h-8 rounded-md border border-espresso/50 bg-cream font-bold text-sm"
            >
              &minus;
            </button>
            <span class="w-5 text-center text-sm font-bold tabular-nums">${item.quantity}</span>
            <button
              type="button"
              data-cart-inc="${idx}"
              aria-label="Tambah porsi"
              class="w-8 h-8 rounded-md border border-espresso bg-ochre-tint text-espresso font-bold text-sm"
            >
              +
            </button>
          </div>
        </div>
      `;
    })
    .join('');

  const grandTotal = state.cart.reduce((sum, item) => sum + item.subtotal, 0);
  elCheckoutTotal.textContent = formatRupiah(grandTotal);
  elBtnSubmitTotal.textContent = formatRupiah(grandTotal);
}

async function handleQrisFileSelection(event) {
  const rawFile = event.target.files?.[0];
  if (!rawFile) return;

  state.isUploadingQris = true;
  state.qrisProofUrl = null;
  elBtnSubmitOrder.disabled = true;
  elQrisPreviewWrap.classList.remove('hidden');
  elQrisCompressInfo.textContent = 'Mengompres dan mengunggah bukti transfer...';

  try {
    const compressed = await compressImageFile(rawFile, { maxDimension: 1080, quality: 0.75 });
    elQrisPreviewImg.src = URL.createObjectURL(compressed);

    const formData = new FormData();
    formData.append('proof', compressed);

    const res = await fetch('/api/uploads/qris', {
      method: 'POST',
      body: formData,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Bukti QRIS gagal diunggah.');

    state.qrisProofUrl = data.url;
    const origKb = Math.round(rawFile.size / 1024);
    const compKb = Math.round(compressed.size / 1024);
    elQrisCompressInfo.textContent = `Siap dikirim (${origKb} KB menjadi ${compKb} KB)`;
    showToast('Bukti QRIS siap dikirim', 'success');
  } catch (err) {
    state.qrisProofUrl = null;
    elQrisCompressInfo.textContent = err.message;
    showToast(err.message, 'error');
  } finally {
    state.isUploadingQris = false;
    elBtnSubmitOrder.disabled = false;
  }
}

async function submitDineInOrder() {
  if (state.cart.length === 0) return;

  const paymentMethod =
    document.querySelector('input[name="payment_method"]:checked')?.value || 'cashier';
  const waNumber = elInputWa.value.trim();

  if (paymentMethod === 'qris' && !state.qrisProofUrl) {
    showToast('Pilih dan unggah screenshot bukti QRIS terlebih dahulu.', 'error');
    return;
  }

  elBtnSubmitOrder.disabled = true;
  elBtnSubmitOrder.firstElementChild.textContent = 'Mengirim pesanan...';

  try {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: tableNumber,
        wa_number: waNumber || null,
        payment_method: paymentMethod,
        payment_proof_url: paymentMethod === 'qris' ? state.qrisProofUrl : null,
        items: state.cart.map((item) => ({
          menu_id: item.menu_id,
          quantity: item.quantity,
          modifier_ids: item.modifier_ids,
          notes: item.notes,
        })),
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Pesanan gagal dibuat.');
    }

    if (waNumber) {
      localStorage.setItem(STORAGE_WA_NUMBER, waNumber);
    }

    state.cart = [];
    state.qrisProofUrl = null;
    elInputQrisFile.value = '';
    elQrisPreviewWrap.classList.add('hidden');

    openOrderStatus(data);
    showToast(`Pesanan ${data.order_code} terkirim ke kasir`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
    await fetchCatalog();
  } finally {
    elBtnSubmitOrder.disabled = false;
    elBtnSubmitOrder.firstElementChild.textContent = 'Buat Pesanan Sekarang';
    renderCheckout();
  }
}

function sendWhatsAppDeliveryOrder() {
  if (state.cart.length === 0) return;
  const name = document.getElementById('input-wa-name').value.trim();
  const address = document.getElementById('input-wa-address').value.trim();

  if (!name || !address) {
    showToast('Lengkapi nama pemesan dan alamat antar terlebih dahulu.', 'error');
    return;
  }

  const grandTotal = state.cart.reduce((sum, item) => sum + item.subtotal, 0);
  const lines = [
    `Halo *${state.store.store_name}*, saya mau pesan antar:`,
    '',
    ...state.cart.map((item, i) => {
      const mods = item.modifiers.length
        ? ` (${item.modifiers.map((m) => m.name).join(', ')})`
        : '';
      const note = item.notes ? `\n   Catatan: ${item.notes}` : '';
      return `${i + 1}. ${item.menu_name}${mods} x${item.quantity} (${formatRupiah(item.subtotal)})${note}`;
    }),
    '',
    `*Total: ${formatRupiah(grandTotal)}*`,
    `Nama: ${name}`,
    `Alamat: ${address}`,
  ];

  const waTarget = state.store.store_wa_number.replace(/\D/g, '');
  const url = `https://wa.me/${waTarget}?text=${encodeURIComponent(lines.join('\n'))}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

// --- SCREEN 4: VINTAGE PAPER TICKET & RUBBER-STAMP CARD ---
function openOrderStatus(order) {
  state.activeOrder = order;
  localStorage.setItem(STORAGE_ACTIVE_ORDER, order.order_code);
  updateActiveOrderHeaderButton();

  if (state.joinedOrderRoom !== order.order_code) {
    socket.emit('join_order', order.order_code);
    state.joinedOrderRoom = order.order_code;
  }

  renderOrderStatus(order);
  showScreen('status');
}

function updateActiveOrderHeaderButton() {
  const code = state.activeOrder?.order_code || localStorage.getItem(STORAGE_ACTIVE_ORDER);
  if (code) {
    elBtnActiveOrder.textContent = `Antrean ${code}`;
    elBtnActiveOrder.classList.remove('hidden');
  } else {
    elBtnActiveOrder.classList.add('hidden');
  }
}

function renderOrderStatus(order) {
  elStatusOrderCode.textContent = order.order_code;
  elStatusTablePill.textContent = order.table_number
    ? `Meja ${order.table_number}`
    : 'Ambil di Kasir';
  elStatusPaymentPill.textContent =
    order.payment_method === 'qris' ? 'QRIS (bukti terkirim)' : 'Bayar di Kasir';
  elStatusTotalPrice.textContent = formatRupiah(order.total_price);

  const isCancelled = order.status === 'cancelled';
  elStatusCancelledBox.classList.toggle('hidden', !isCancelled);
  elStatusProgressCard.classList.toggle('hidden', isCancelled);

  const stageMap = {
    pending_payment: 1,
    preparing: 2,
    ready: 3,
  };
  const activeStage = stageMap[order.status] || 0;

  [1, 2, 3].forEach((step) => {
    const el = document.getElementById(`step-${step}`);
    if (step < activeStage) {
      el.className = 'p-2.5 rounded-md border border-mahogany bg-mahogany-tint text-espresso text-left';
    } else if (step === activeStage) {
      el.className = 'p-2.5 rounded-md border-2 border-espresso bg-mahogany text-cream text-left';
    } else {
      el.className = 'p-2.5 rounded-md border border-rule bg-paper text-sepia text-left';
    }
  });

  if (order.status === 'pending_payment') {
    elStatusInstruction.textContent =
      order.payment_method === 'qris'
        ? 'Bukti QRIS sudah diterima kasir. Tunggu verifikasi pembayaran agar pesanan segera diracik (batas 15 menit).'
        : `Sebutkan nomor ${order.order_code} di meja kasir untuk melunasi pembayaran dalam 15 menit.`;
  } else if (order.status === 'preparing') {
    elStatusInstruction.textContent =
      'Pembayaran lunas. Pesanan Anda sedang diracik di dapur warkop.';
  } else if (order.status === 'ready') {
    elStatusInstruction.textContent = `Pesanan ${order.order_code} sudah siap. Silakan ambil di meja saji atau tunggu diantar.`;
  }

  elStatusItemsList.innerHTML = (order.items || [])
    .map((item) => {
      const mods = (item.modifiers || []).map((m) => m.name).join(', ');
      return `
        <div class="flex items-start justify-between gap-2">
          <div>
            <div class="font-semibold text-espresso">${item.quantity}x ${escapeHtml(item.menu_name_snapshot)}</div>
            ${mods ? `<div class="text-xs text-sepia">${escapeHtml(mods)}</div>` : ''}
            ${item.notes ? `<div class="text-xs text-mahogany">Catatan: ${escapeHtml(item.notes)}</div>` : ''}
          </div>
          <span class="text-xs font-bold text-espresso tabular-nums">${formatRupiah(item.subtotal)}</span>
        </div>
      `;
    })
    .join('');

  // Render tactile 10-stamp card with vintage mahogany ink stamps
  if (order.customer) {
    const totalStamps = order.customer.stamps_count;
    const cycleCount = totalStamps > 0 && totalStamps % 10 === 0 ? 10 : totalStamps % 10;
    const freeRewards = Math.floor(totalStamps / 10);

    elStampCard.classList.remove('hidden');
    elStampWaLabel.textContent = `+${order.customer.wa_number}`;
    elStampCountBadge.textContent = `${cycleCount} / 10`;

    elStampGrid.innerHTML = Array.from({ length: 10 }, (_, idx) => {
      const filled = idx < cycleCount;
      const isFinalBonus = idx === 9;
      if (filled) {
        return `
          <div class="aspect-square rounded-full bg-mahogany text-cream border border-espresso flex flex-col items-center justify-center stamp-ink">
            <span class="font-display text-[11px] font-extrabold leading-none">CAP</span>
            <span class="text-[9px] text-ochre font-bold tabular-nums mt-0.5">${idx + 1}</span>
          </div>
        `;
      }
      return `
        <div class="aspect-square rounded-full border border-dashed ${
          isFinalBonus ? 'border-ochre bg-ochre-tint text-espresso' : 'border-sepia/50 bg-cream text-sepia'
        } flex items-center justify-center text-[11px] font-bold tabular-nums">
          ${isFinalBonus ? 'Gratis' : idx + 1}
        </div>
      `;
    }).join('');

    if (freeRewards > 0 && cycleCount === 10) {
      elStampFooterText.textContent =
        '10 stempel lengkap. Tunjukkan kartu ini di kasir untuk menukar 1 kopi gratis.';
    } else {
      elStampFooterText.textContent = `Total stempel terkumpul: ${totalStamps}. Kumpulkan 10 cap untuk 1 gelas kopi gratis.`;
    }
  } else {
    elStampCard.classList.add('hidden');
  }
}

async function loadSavedOrderIfAny(openImmediately = false) {
  const savedCode = localStorage.getItem(STORAGE_ACTIVE_ORDER);
  if (!savedCode) return;

  try {
    const clean = savedCode.replace(/^#/, '');
    const res = await fetch(`/api/orders/${encodeURIComponent(clean)}`);
    if (!res.ok) {
      localStorage.removeItem(STORAGE_ACTIVE_ORDER);
      updateActiveOrderHeaderButton();
      return;
    }
    const order = await res.json();
    state.activeOrder = order;
    updateActiveOrderHeaderButton();

    if (openImmediately || ['pending_payment', 'preparing'].includes(order.status)) {
      socket.emit('join_order', order.order_code);
      state.joinedOrderRoom = order.order_code;
      if (openImmediately) {
        renderOrderStatus(order);
        showScreen('status');
      }
    }
  } catch {
    // Ignore transient offline error on startup
  }
}

// --- EVENT LISTENERS ---
elCategoryTabs.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-cat-id]');
  if (!btn) return;
  state.activeCategoryId = Number(btn.dataset.catId);
  renderCategoryTabs();
  const target = document.getElementById(`cat-section-${state.activeCategoryId}`);
  target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

elMenuContainer.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-menu-id]');
  if (!btn || btn.disabled) return;
  openModifierModal(Number(btn.dataset.menuId));
});

document.getElementById('btn-close-modal').addEventListener('click', closeModifierModal);
elModifierModal.addEventListener('click', (e) => {
  if (e.target === elModifierModal) closeModifierModal();
});
elModalModifiersBody.addEventListener('change', recalculateModalPrice);

document.getElementById('btn-modal-qty-minus').addEventListener('click', () => {
  if (state.modalQty > 1) {
    state.modalQty -= 1;
    elModalQtyValue.textContent = String(state.modalQty);
    recalculateModalPrice();
  }
});
document.getElementById('btn-modal-qty-plus').addEventListener('click', () => {
  if (state.modalQty < 99) {
    state.modalQty += 1;
    elModalQtyValue.textContent = String(state.modalQty);
    recalculateModalPrice();
  }
});
elBtnModalAddCart.addEventListener('click', addModalSelectionToCart);

document.getElementById('btn-open-checkout').addEventListener('click', () => {
  renderCheckout();
  showScreen('checkout');
});
document.getElementById('btn-back-to-menu').addEventListener('click', () => showScreen('menu'));

elCheckoutItems.addEventListener('click', (e) => {
  const decBtn = e.target.closest('button[data-cart-dec]');
  const incBtn = e.target.closest('button[data-cart-inc]');
  if (decBtn) {
    const idx = Number(decBtn.dataset.cartDec);
    const item = state.cart[idx];
    if (!item) return;
    item.quantity -= 1;
    if (item.quantity <= 0) state.cart.splice(idx, 1);
    else item.subtotal = item.unitPrice * item.quantity;
    renderCheckout();
    updateCartBarVisibility('checkout');
  } else if (incBtn) {
    const idx = Number(incBtn.dataset.cartInc);
    const item = state.cart[idx];
    if (!item || item.quantity >= 99) return;
    item.quantity += 1;
    item.subtotal = item.unitPrice * item.quantity;
    renderCheckout();
    updateCartBarVisibility('checkout');
  }
});

document.querySelectorAll('input[name="payment_method"]').forEach((radio) => {
  radio.addEventListener('change', (e) => {
    const isQris = e.target.value === 'qris';
    elQrisUploadBox.classList.toggle('hidden', !isQris);
  });
});

elInputQrisFile.addEventListener('change', handleQrisFileSelection);
elBtnSubmitOrder.addEventListener('click', submitDineInOrder);
document.getElementById('btn-send-wa').addEventListener('click', sendWhatsAppDeliveryOrder);

document.getElementById('btn-new-order').addEventListener('click', () => showScreen('menu'));
elBtnActiveOrder.addEventListener('click', () => {
  if (state.activeOrder) {
    openOrderStatus(state.activeOrder);
  } else {
    loadSavedOrderIfAny(true);
  }
});

// --- SOCKET.IO LISTENERS ---
socket.on('connect', () => {
  if (state.activeOrder?.order_code) {
    socket.emit('join_order', state.activeOrder.order_code);
  }
});

socket.on('order_updated', (updatedOrder) => {
  if (!state.activeOrder || updatedOrder.order_code !== state.activeOrder.order_code) return;
  state.activeOrder = updatedOrder;
  renderOrderStatus(updatedOrder);

  if (updatedOrder.status === 'preparing') {
    showToast('Pembayaran lunas. Pesanan mulai diracik.', 'success');
  } else if (updatedOrder.status === 'ready') {
    showToast(`Pesanan ${updatedOrder.order_code} sudah siap diambil.`, 'success');
  } else if (updatedOrder.status === 'cancelled') {
    showToast('Pesanan dibatalkan.', 'error');
  }
});

socket.on('menu_updated', (updatedMenu) => {
  const existing = state.menusById.get(updatedMenu.id);
  if (!existing) return;
  existing.base_price = updatedMenu.base_price;
  existing.is_available = updatedMenu.is_available;
  renderMenuList();
});

// Bootstrap
initModeHeader();
fetchCatalog()
  .then(() => loadSavedOrderIfAny(false))
  .catch((err) => {
    elMenuContainer.innerHTML = `<div class="p-4 rounded-lg bg-brick-tint text-brick border border-brick/40 text-sm font-medium">${escapeHtml(err.message)}</div>`;
  });
