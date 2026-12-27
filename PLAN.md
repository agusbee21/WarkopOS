# Roadmap Belajar & Eksekusi: Web Operasional Warkop (MVP)

## Fitur Utama
1. Menu Digital via QR Meja (`?meja=04`) + *Modifier* (Es/Panas, Topping).
2. Status Antrean *Real-Time* (HP Pelanggan & Tablet Kasir).
3. Pesan Antar Langsung via WhatsApp (tanpa potongan aplikasi).
4. Kartu Stempel Digital berbasis Nomor WA (otomatis +1 saat kasir klik Lunas).

---

## Fase 1: Fondasi & Database (Hari 1–2)
**Konsep yang dipelajari:** Setup Express, SQLite (`better-sqlite3`), Relasi Tabel (PK/FK).
- [x] Inisialisasi struktur folder (`backend/` dan `frontend/`) & Git repository.
- [x] Install *package* backend: `express`, `cors`, `better-sqlite3`, `socket.io`, `multer`, `node-cron`, `bcryptjs`, `dotenv`.
- [x] Buat koneksi database SQLite dan pastikan server Express berjalan.
- [x] Tulis script `CREATE TABLE` untuk 7 tabel: `categories`, `menus`, `modifiers`, `customers`, `orders`, `order_items`, `store_settings`.
- [x] Buat script *seeder* untuk mengisi 10–12 data dummy menu warkop asli beserta *modifier*-nya.

## Fase 2: REST API & Logika Bisnis (Hari 3–5)
**Konsep yang dipelajari:** Routing, HTTP Methods, Validasi Input, Keamanan Perhitungan Harga, Database Transaction.
- [x] `GET /api/menus` — Mengambil daftar kategori, menu, dan *modifier* terkait.
- [x] `POST /api/orders` — Membuat pesanan baru, generate `order_code` (misal: `#A04`), dan **menghitung ulang total harga di backend** berdasarkan data database.
- [x] `GET /api/orders/:order_code` — Mengambil status pesanan + jumlah stempel terbaru milik pelanggan.
- [x] `GET /api/cashier/orders?status=active` — Mengambil pesanan `pending_payment` dan `preparing`.
- [x] `PATCH /api/cashier/orders/:id/confirm` — Ubah status ke `preparing` + otomatis tambah `+1` stempel ke tabel `customers` (gunakan DB Transaction).
- [x] `PATCH /api/cashier/orders/:id/ready` & `/cancel` — Ubah status pesanan ke `ready` atau `cancelled`.
- [x] `POST /api/cashier/verify-pin` & `PATCH /api/cashier/menus/:id` — Verifikasi PIN 4 digit (bcrypt) dan update harga / status `is_available`.
- [x] Tes semua endpoint secara terotomatisasi & manual.

## Fase 3: Real-Time & Automation (Hari 6–7)
**Konsep yang dipelajari:** WebSocket (`socket.io` Rooms & Events), File Upload (`multer`), Cron Job (`node-cron`).
- [x] Integrasikan Socket.io di `server.js` dengan pembagian *room*: `cashier` dan `order_<order_code>`.
- [x] Emit event `new_order` ke *room* `cashier` setiap kali `POST /api/orders` berhasil.
- [x] Emit event `order_updated` ke *room* pelanggan setiap kali kasir mengubah status pesanan.
- [x] Setup `multer` untuk upload *screenshot* bukti transfer QRIS (batasi ukuran & tipe file gambar).
- [x] Buat `node-cron` yang berjalan tiap 1 menit untuk **Auto-Batal 15 Menit** pada pesanan `pending_payment`.

## Fase 4: Frontend Pelanggan — Mobile First (Hari 8–10)
**Konsep yang dipelajari:** Mobile-first UI, URL Query Params, State Management Keranjang, Fetch API.
- [x] **Layar 1 (Menu):** Baca parameter `?meja=XX` dari URL, tampilkan tab kategori, kartu menu, badge "Habis", dan *sticky bar* keranjang.
- [x] **Layar 2 (Popup Modifier):** *Bottom sheet* untuk pilih *modifier* wajib (Radio), *topping* (Checkbox), catatan, dan kalkulasi harga *live*.
- [x] **Layar 3 (Checkout):** Ringkasan pesanan, input Nomor WA (stempel), pilihan Bayar di Kasir / Upload QRIS.
- [x] **Fitur Pesan Antar WA:** Jika URL tanpa `?meja`, ubah tombol checkout menjadi generator link `https://wa.me/628xxx?text=...` dengan format rapi.
- [x] **Layar 4 (Status & Stempel):** Tampilkan Kode Pesanan, *progress bar* 3 tahap (terhubung Socket.io), dan visual kartu 10 stempel.

## Fase 5: Frontend Kasir & Dapur — Tablet Landscape (Hari 11–12)
**Konsep yang dipelajari:** Socket Listener di Browser, HTML5 Audio API, Screen Wake Lock API.
- [x] **Layar 5 (Dashboard 2 Kolom):** Kolom Kiri (*Menunggu Bayar*) dan Kolom Kanan (*Sedang Dibuat*).
- [x] Pasang listener `new_order` agar kartu muncul otomatis + bunyikan audio notifikasi (`chime.wav`).
- [x] Pasang tombol aksi cepat: **Batal**, **Lunas & Masak**, dan **Selesai & Panggil**.
- [x] Implementasikan **Screen Wake Lock API** agar layar tablet tidak *sleep* otomatis.
- [x] **Layar 6 (Kelola Stok & Harga):** Modal input PIN 4 digit, lalu tampilkan daftar menu dengan *toggle* Tersedia/Habis dan edit harga cepat.

## Fase 6: Testing & Deployment (Hari 13–14)
**Konsep yang dipelajari:** Edge-Case Testing, Kompresi Gambar Client-Side, VPS Deployment & HTTPS.
- [x] Tambahkan kompresi gambar bukti QRIS di browser sebelum dikirim ke server.
- [x] Uji coba *end-to-end* (automated integration tests + live smoke test).
- [x] Siapkan `.env` untuk produksi & panduan deploy VPS (HTTPS).
