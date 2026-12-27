import { CONFIG } from './config.js';

export const STATE_KEYS = ['order', 'status', 'stamps', 'room', 'http'];

export const FLOWS = [
  {
    id: 'qr-order-to-cashier',
    group: 'alur utama',
    title: 'Pesan QR Meja & Hitung Harga di Server',
    summary: 'Pelanggan scan ?meja=04, pilih modifier, kirim pesanan, backend menghitung ulang total dari SQLite lalu membunyikan notifikasi di tablet kasir.',
    initialState: { order: '-', status: '-', stamps: '0', room: 'cashier', http: '-' },
    steps: [
      {
        from: 'customer',
        to: 'api',
        kind: 'http',
        label: 'GET /api/menus',
        node: 'frontend:fetchCatalog',
        line: "const res = await fetch('/api/menus');",
        state: { http: 'GET /menus' },
        text: 'Saat pelanggan membuka /?meja=04, browser langsung memuat kategori, daftar menu, dan grup modifier dalam satu request agar tidak terjadi N+1 fetch.',
        sees: 'Papan nama warkop menampilkan badge "Meja 04" beserta daftar menu bergaris rapi.',
      },
      {
        from: 'api',
        to: 'db',
        kind: 'db',
        label: 'SELECT categories, menus, modifiers',
        node: 'backend:getCatalog',
        line: "SELECT id, category_id, name, description, base_price, is_available, image_url",
        state: { http: '200 OK' },
        text: 'menuService.getCatalog mengambil seluruh kategori, menu, modifier, dan pengaturan toko publik lalu mengelompokkannya ke satu payload JSON.',
      },
      {
        from: 'customer',
        to: 'customer',
        kind: 'ui',
        label: 'Pilih modifier & masukkan keranjang',
        node: 'frontend:addModalSelectionToCart',
        line: 'const unitPrice = state.modalMenu.base_price + extra;',
        text: 'Di bottom sheet, pelanggan memilih opsi wajib (Radio) seperti Es/Panas dan topping opsional (Checkbox). Kalkulasi harga di browser hanya untuk pratinjau visual.',
        sees: 'Sticky cart bar muncul di bawah layar menampilkan jumlah item dan estimasi total.',
      },
      {
        from: 'customer',
        to: 'api',
        kind: 'http',
        label: 'POST /api/orders (ID menu & modifier)',
        node: 'frontend:submitDineInOrder',
        line: "const res = await fetch('/api/orders', {",
        state: { http: 'POST /orders' },
        text: 'Frontend hanya mengirim menu_id, quantity, modifier_ids, catatan, dan nomor WA—bukan mempercayakan harga akhir kepada client.',
      },
      {
        from: 'api',
        to: 'db',
        kind: 'db',
        label: 'TX: hitung harga DB + simpan snapshot',
        node: 'backend:createOrder',
        line: 'const unitPrice = menu.base_price + modifiersExtra;',
        state: { order: '#A04', status: 'pending_payment', http: '201 CREATED' },
        text: 'Di dalam satu SQLite Transaction, orderService memvalidasi stok & modifier wajib, menghitung ulang unitPrice + grandTotal langsung dari DB, upsert nomor WA pelanggan, dan menyimpan snapshot nama/harga ke order_items.',
      },
      {
        from: 'api',
        to: 'socket',
        kind: 'queue',
        label: 'emit new_order -> room cashier',
        node: 'realtime:setupSocketHandlers',
        line: "io.to('cashier').emit('new_order', order);",
        state: { room: 'cashier' },
        text: 'Segera setelah transaksi SQLite commit, server menembakkan event new_order khusus ke room cashier agar kasir langsung tahu ada pesanan baru.',
      },
      {
        from: 'socket',
        to: 'cashier',
        kind: 'ui',
        label: 'Kartu muncul + bunyikan chime.wav',
        node: 'frontend:cashier.js',
        line: "socket.on('new_order', (order) => {",
        text: 'Tablet kasir menerima event new_order, menambahkan tiket #A04 di kolom kiri (Menunggu Bayar), dan memutar audio notifikasi chime.wav.',
        sees: 'Tiket baru #A04 (Meja 04) langsung muncul di kolom Menunggu Bayar disertai suara lonceng.',
      },
      {
        from: 'customer',
        to: 'socket',
        kind: 'queue',
        label: 'join_order #A04 (room terisolasi)',
        node: 'frontend:openOrderStatus',
        line: "socket.emit('join_order', order.order_code);",
        state: { room: 'order_A04' },
        text: 'HP pelanggan menyimpan kode #A04 di localStorage dan bergabung ke room order_A04 agar menerima pembaruan status secara real-time tanpa bocor ke meja lain.',
        sees: 'Layar berpindah ke Tiket Antrean #A04 dengan tahap 1 (Menunggu Bayar) aktif.',
      },
    ],
  },

  {
    id: 'qris-compress-upload',
    group: 'alur utama',
    title: 'Kompresi Browser & Upload Bukti QRIS',
    summary: 'Screenshot bukti transfer QRIS dikompres di browser dengan Canvas API sebelum dikirim ke endpoint Multer yang memvalidasi MIME dan ukuran file.',
    initialState: { order: '-', status: 'checkout', stamps: '-', room: '-', http: '-' },
    steps: [
      {
        from: 'customer',
        to: 'customer',
        kind: 'ui',
        label: 'Kompres gambar via HTML5 Canvas',
        node: 'frontend:imageCompress.js',
        line: 'canvas.toBlob(',
        text: 'Sebelum dikirim lewat Wi-Fi warkop, compressImageFile mengecilkan dimensi maksimal ke 1080px dan mengonversi ke JPEG kualitas 0.75 langsung di browser.',
        sees: 'Pratinjau bukti transfer tampil di layar beserta info penghematan ukuran KB.',
      },
      {
        from: 'customer',
        to: 'api',
        kind: 'http',
        label: 'POST /api/uploads/qris (multipart)',
        node: 'frontend:handleQrisFileSelection',
        line: "const res = await fetch('/api/uploads/qris', {",
        state: { http: 'POST /uploads/qris' },
        text: 'File hasil kompresi dibungkus FormData dengan field "proof" lalu diunggah ke backend sebelum pelanggan menekan tombol Buat Pesanan.',
      },
      {
        from: 'api',
        to: 'db',
        kind: 'call',
        label: 'Multer validasi MIME & simpan uploads/',
        node: 'backend:createQrisUploadMiddleware',
        line: 'if (!ALLOWED_MIME_TO_EXT[file.mimetype]) {',
        state: { http: '201 CREATED' },
        text: 'Middleware Multer menolak file non-gambar (hanya JPG/PNG/WEBP), membatasi ukuran maksimal 3 MB, dan menyimpan file dengan nama acak aman di backend/uploads/.',
      },
      {
        from: 'api',
        to: 'customer',
        kind: 'http',
        label: 'Kembalikan URL /uploads/qris-xxx.jpg',
        node: 'backend:apiRoutes.js',
        line: 'url: buildPublicUploadPath(req.file.filename),',
        text: 'Server mengembalikan path publik bukti transfer yang kemudian disertakan sebagai payment_proof_url saat POST /api/orders.',
        sees: 'Status "Siap dikirim" muncul; kasir nantinya bisa membuka bukti ini lewat modal lightbox.',
      },
    ],
  },

  {
    id: 'confirm-stamp-ready',
    group: 'alur utama',
    title: 'Lunas (+1 Stempel Atomik) hingga Siap Diambil',
    summary: 'Kasir mengonfirmasi pembayaran dalam satu SQLite Transaction (+1 stempel), mendorong update ke HP pelanggan, lalu menandai pesanan siap dipanggil.',
    initialState: { order: '#A04', status: 'pending_payment', stamps: '2', room: 'order_A04', http: '-' },
    steps: [
      {
        from: 'cashier',
        to: 'api',
        kind: 'http',
        label: 'PATCH /cashier/orders/:id/confirm',
        node: 'frontend:handleOrderAction',
        line: 'const res = await fetch(`/api/cashier/orders/${orderId}/${action}`, {',
        state: { http: 'PATCH /confirm' },
        text: 'Setelah menerima uang tunai atau mengecek bukti QRIS, kasir menekan tombol Lunas & Masak pada kartu antrean #A04.',
      },
      {
        from: 'api',
        to: 'db',
        kind: 'db',
        label: 'TX: status=preparing & stamps_count + 1',
        node: 'backend:confirmOrder',
        line: 'SET stamps_count = stamps_count + 1, updated_at = datetime(\'now\')',
        state: { status: 'preparing', stamps: '3', http: '200 OK' },
        text: 'confirmOrder membungkus perubahan status dan penambahan +1 stempel dalam satu SQLite Transaction dengan guard WHERE status = pending_payment agar atomik.',
      },
      {
        from: 'api',
        to: 'socket',
        kind: 'queue',
        label: 'emit order_updated -> room order_A04',
        node: 'realtime:setupSocketHandlers',
        line: "io.to(room).emit('order_updated', order);",
        state: { room: 'order_A04' },
        text: 'Socket.io mengirim objek pesanan terbaru (termasuk stamps_count terbaru) hanya ke room order_A04 dan room cashier.',
      },
      {
        from: 'socket',
        to: 'customer',
        kind: 'ui',
        label: 'Progress -> Sedang Dibuat + Cap Baru',
        node: 'frontend:renderOrderStatus',
        line: 'const totalStamps = order.customer.stamps_count;',
        text: 'Layar pelanggan langsung memperbarui progress bar ke tahap 2 dan mengisi lingkaran cap ke-3 pada Kartu Stempel Warkop tanpa perlu refresh halaman.',
        sees: 'Tiket pelanggan berpindah ke "Sedang Dibuat" dan kartu stempel bertambah menjadi 3 / 10.',
      },
      {
        from: 'cashier',
        to: 'api',
        kind: 'http',
        label: 'PATCH /cashier/orders/:id/ready',
        node: 'backend:markOrderReady',
        line: "SET status = 'ready', updated_at = datetime('now')",
        state: { status: 'ready', http: '200 OK' },
        text: 'Begitu kopi dan Indomie selesai diracik, kasir menekan Selesai & Panggil. Backend memastikan status sebelumnya adalah preparing sebelum mengubahnya ke ready.',
      },
      {
        from: 'socket',
        to: 'customer',
        kind: 'ui',
        label: 'Notifikasi Siap Diambil',
        node: 'frontend:customer.js',
        line: "showToast(`Pesanan ${updatedOrder.order_code} sudah siap diambil.`, 'success');",
        text: 'HP pelanggan langsung menerima event order_updated tahap 3 sementara kartu #A04 menghilang dari antrean aktif kasir dan masuk ke Riwayat Siap.',
        sees: 'Toast hijau/mahoni muncul: "Pesanan #A04 sudah siap diambil."',
      },
    ],
  },

  {
    id: 'wa-delivery-mode',
    group: 'alur utama',
    title: 'Mode Pesan Antar Langsung via WhatsApp',
    summary: 'Ketika halaman dibuka tanpa parameter ?meja, UI otomatis berganti dari pembayaran kasir menjadi generator tautan WhatsApp tanpa potongan aplikasi.',
    initialState: { order: 'WA-Draft', status: 'delivery', stamps: '-', room: '-', http: '-' },
    steps: [
      {
        from: 'customer',
        to: 'customer',
        kind: 'route',
        label: 'Deteksi URL tanpa ?meja',
        node: 'frontend:initModeHeader',
        line: "elContextBadge.textContent = 'Pesan Antar WA';",
        text: 'initModeHeader memeriksa URLSearchParams. Karena parameter meja kosong, panel checkout dine-in disembunyikan dan panel Pesan Antar WA diaktifkan.',
        sees: 'Badge header berubah menjadi "Pesan Antar WA" berwarna oker karamel.',
      },
      {
        from: 'customer',
        to: 'customer',
        kind: 'ui',
        label: 'Susun format pesan & buka wa.me',
        node: 'frontend:sendWhatsAppDeliveryOrder',
        line: 'const url = `https://wa.me/${waTarget}?text=${encodeURIComponent(lines.join(\'\\n\'))}`;',
        state: { status: 'wa.me opened' },
        text: 'Setelah pelanggan mengisi nama dan alamat, seluruh item keranjang, modifier, catatan, dan total harga diformat rapi lalu diarahkan ke nomor WhatsApp warkop.',
        sees: 'Aplikasi WhatsApp langsung terbuka dengan draf pesan pesanan yang siap dikirim.',
      },
    ],
  },

  {
    id: 'auto-cancel-15m',
    group: 'real-time & otomasi',
    title: 'Auto-Batal 15 Menit via node-cron',
    summary: 'Job terjadwal tiap menit membersihkan pesanan belum dibayar yang melewati 15 menit lalu menyiarkan status batal secara real-time.',
    initialState: { order: '#A09', status: 'pending_payment', stamps: '0', room: 'order_A09', http: '-' },
    steps: [
      {
        from: 'cron',
        to: 'cron',
        kind: 'queue',
        label: 'Tick cron setiap 1 menit (* * * * *)',
        node: 'jobs:startAutoCancelJob',
        line: "const task = cron.schedule('* * * * *', () => {",
        text: 'node-cron berjalan otomatis di background server Express setiap menit tanpa perlu intervensi manual kasir.',
      },
      {
        from: 'cron',
        to: 'db',
        kind: 'db',
        label: 'UPDATE pending_payment > 15 mnt -> cancelled',
        node: 'backend:cancelExpiredOrders',
        line: "WHERE status = 'pending_payment'",
        state: { status: 'cancelled' },
        text: 'cancelExpiredOrders mencari pesanan pending_payment dengan created_at melewati batas ORDER_EXPIRE_MINUTES lalu membatalkannya secara atomik di dalam transaksi.',
      },
      {
        from: 'cron',
        to: 'socket',
        kind: 'queue',
        label: 'Broadcast order_updated (cancelled)',
        node: 'jobs:startAutoCancelJob',
        line: 'socketBus.emitOrderUpdated(order);',
        text: 'Setiap pesanan yang dibatalkan langsung dipancarkan ke room cashier dan room order_A09.',
      },
      {
        from: 'socket',
        to: 'cashier',
        kind: 'ui',
        label: 'Hapus tiket dari kolom Menunggu Bayar',
        node: 'frontend:cashier.js',
        line: 'state.orders.delete(order.id);',
        text: 'Dashboard kasir langsung membersihkan tiket #A09 sehingga kolom Menunggu Bayar tidak menumpuk oleh pesanan ghost.',
        sees: 'Tiket #A09 hilang otomatis dari layar kasir, sementara HP pelanggan menampilkan banner "Pesanan dibatalkan".',
      },
    ],
  },

  {
    id: 'fail-stock-and-double-confirm',
    group: 'keamanan & validasi',
    title: 'Cegah Stok Habis & Klik Ganda Stempel (409)',
    summary: 'Menunjukkan dua guard kritis di orderService: menolak pesanan menu yang baru habis dan melindungi transaksi stempel dari klik ganda kasir.',
    breaks: 'orderService.createOrder (stok habis) & orderService.confirmOrder (state guard)',
    recovery: 'HTTP 409 Conflict -> transaksi tidak mengubah DB, stempel tetap aman, UI memuat ulang katalog/antrean.',
    initialState: { order: '#A04', status: 'preparing', stamps: '1', room: 'cashier', http: '-' },
    steps: [
      {
        from: 'customer',
        to: 'api',
        kind: 'http',
        label: 'POST /api/orders (menu baru saja habis)',
        node: 'frontend:submitDineInOrder',
        line: "const res = await fetch('/api/orders', {",
        state: { http: 'POST /orders' },
        text: 'Pelanggan menekan Buat Pesanan untuk Roti Bakar tepat beberapa detik setelah kasir menandai stoknya habis.',
      },
      {
        from: 'api',
        to: 'db',
        kind: 'db',
        outcome: 'fail',
        label: 'Tolak: is_available === 0 (409)',
        node: 'backend:createOrder',
        line: 'if (!menu.is_available) {',
        state: { http: '409 CONFLICT' },
        text: 'createOrder mengecek kolom is_available di SQLite. Karena 0, AppError(409) dilempar sehingga seluruh transaksi di-rollback otomatis.',
        sees: 'Toast merah bata muncul ("Maaf, stok Roti Bakar sedang habis") dan daftar menu diperbarui.',
      },
      {
        from: 'cashier',
        to: 'api',
        kind: 'http',
        label: 'Kasir klik Lunas 2x (double-click)',
        node: 'frontend:handleOrderAction',
        line: 'const res = await fetch(`/api/cashier/orders/${orderId}/${action}`, {',
        state: { http: 'PATCH /confirm (2x)' },
        text: 'Simulasi insiden nyata di tablet kasir: tombol Lunas tertekan dua kali atau kasir mengklik pesanan yang baru saja dibatalkan cron.',
      },
      {
        from: 'api',
        to: 'db',
        kind: 'db',
        outcome: 'fail',
        label: 'Guard: changes === 0 -> blokir +1 stempel',
        node: 'backend:confirmOrder',
        line: 'if (updateRes.changes === 0) {',
        state: { stamps: '1 (tetap)', http: '409 CONFLICT' },
        text: 'Karena query UPDATE mensyaratkan AND status = pending_payment, klik kedua menghasilkan changes === 0 dan melempar 409 SEBELUM baris UPDATE customers dijalankan.',
      },
      {
        from: 'api',
        to: 'cashier',
        kind: 'http',
        outcome: 'fail',
        label: 'errorHandler -> JSON 409 terstruktur',
        node: 'backend:errorHandler',
        line: 'if (err instanceof AppError) {',
        text: 'Central errorHandler menangkap AppError dan mengirim pesan informatif ke kasir tanpa crash server.',
        sees: 'Stempel pelanggan tetap 1 (tidak ganda), dan antrean kasir disinkron ulang.',
      },
    ],
  },

  {
    id: 'fail-pin-stock-sync',
    group: 'keamanan & validasi',
    title: 'Proteksi PIN Kasir & Sinkron Stok Real-Time',
    summary: 'Request ubah harga tanpa token PIN ditolak 401; setelah verifikasi PIN bcryptjs, perubahan stok kasir langsung menyebar ke semua HP pelanggan.',
    breaks: 'requireCashierAuth (tanpa header x-cashier-token)',
    recovery: 'HTTP 401 -> Modal PIN 4 digit dibuka, lalu token sesi diterbitkan setelah verifikasi bcryptjs.',
    initialState: { order: '-', status: 'locked', stamps: '-', room: 'all', http: '-' },
    steps: [
      {
        from: 'cashier',
        to: 'api',
        kind: 'http',
        outcome: 'fail',
        label: 'PATCH /cashier/menus/:id (tanpa token)',
        node: 'backend:requireCashierAuth',
        line: 'if (!verifyToken(headerToken)) {',
        state: { status: 'locked', http: '401 UNAUTHORIZED' },
        text: 'Jika ada yang mencoba menembak endpoint ubah harga/stok langsung lewat curl/Postman tanpa token PIN, middleware requireCashierAuth langsung memblokir dengan 401.',
      },
      {
        from: 'cashier',
        to: 'api',
        kind: 'http',
        label: 'POST /cashier/verify-pin (PIN 4 digit)',
        node: 'frontend:submitPin',
        line: "const res = await fetch('/api/cashier/verify-pin', {",
        state: { http: 'POST /verify-pin' },
        text: 'Kasir mengetik 4 digit PIN di keypad modal untuk membuka panel Kelola Stok & Harga.',
      },
      {
        from: 'api',
        to: 'db',
        kind: 'db',
        label: 'bcryptjs.compareSync + terbitkan token',
        node: 'backend:apiRoutes.js',
        line: 'if (!row || !bcrypt.compareSync(pin, row.value)) {',
        state: { status: 'unlocked', http: '200 OK' },
        text: 'Server membandingkan PIN dengan hash bcryptjs di tabel store_settings lalu menerbitkan token sesi acak x-cashier-token.',
      },
      {
        from: 'cashier',
        to: 'api',
        kind: 'http',
        label: 'PATCH /cashier/menus/:id (Habis)',
        node: 'frontend:patchMenu',
        line: "'x-cashier-token': state.cashierToken || '',",
        state: { http: 'PATCH /menus/:id' },
        text: 'Kasir menekan toggle Habis pada satu menu; frontend menyertakan header x-cashier-token yang valid.',
      },
      {
        from: 'api',
        to: 'db',
        kind: 'db',
        label: 'UPDATE menus SET is_available = 0',
        node: 'backend:updateMenu',
        line: "db.prepare('UPDATE menus SET base_price = ?, is_available = ? WHERE id = ?').run(",
        state: { http: '200 OK' },
        text: 'menuService memvalidasi harga & status lalu menyimpan perubahan ke SQLite.',
      },
      {
        from: 'api',
        to: 'socket',
        kind: 'queue',
        label: 'io.emit menu_updated -> semua HP',
        node: 'realtime:setupSocketHandlers',
        line: "io.emit('menu_updated', menu);",
        text: 'Perubahan stok langsung disiarkan ke seluruh pelanggan yang sedang membuka halaman menu.',
      },
      {
        from: 'socket',
        to: 'customer',
        kind: 'ui',
        label: 'Render badge "Habis" seketika',
        node: 'frontend:customer.js',
        line: "socket.on('menu_updated', (updatedMenu) => {",
        text: 'HP pelanggan memperbarui state menu lokal dan me-render ulang daftar menu tanpa perlu reload.',
        sees: 'Tombol "+ Tambah" pada menu tersebut langsung berubah menjadi badge merah bata "Habis".',
      },
    ],
  },
];

export function lanesOf(flow) {
  const order = CONFIG.laneOrder || CONFIG.iso.nodes.map((n) => n.id);
  const used = new Set();
  for (const s of flow.steps) {
    used.add(s.from);
    used.add(s.to);
  }
  return order.filter((l) => used.has(l));
}

export function stateAt(flow, step) {
  const cur = { ...(flow.initialState || {}) };
  for (let i = 0; i <= step && i < flow.steps.length; i++) {
    if (flow.steps[i].state) Object.assign(cur, flow.steps[i].state);
  }
  return cur;
}

export function findNeedleRow(node, text, needle) {
  if (!text) return node?.row ?? 0;
  const lines = text.split('\n');
  const start = node?.row ?? 0;
  const end = node?.endRow ?? (lines.length - 1);
  if (needle) {
    for (let i = start; i <= Math.min(end, lines.length - 1); i++) {
      if (lines[i].includes(needle)) return i;
    }
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes(needle)) return i;
    }
  }
  return start;
}
