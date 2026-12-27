# Warkop Seduh Nusantara — Web Operasional UMKM (MVP)

Aplikasi web operasional warkop UMKM yang ringan, *real-time*, dan *pay-first* berbasis **Node.js, Express, SQLite (`better-sqlite3`), Socket.io, Multer, `node-cron`, dan Tailwind CSS**.

## Fitur Utama
1. **Menu Digital QR Meja (`/?meja=04`)** lengkap dengan *modifier* wajib (Es/Panas, Level Pedas/Gula) dan *topping* opsional.
2. **Pesan Antar Langsung via WhatsApp (`/`)** — tanpa parameter `?meja`, checkout otomatis menghasilkan tautan `https://wa.me/...` berformat rapi.
3. **Antrean Real-Time & Dashboard Kasir Tablet Landscape (`/cashier`)** — 2 kolom (*Menunggu Bayar* & *Sedang Dibuat*), notifikasi audio `chime.wav`, *Screen Wake Lock API*, dan proteksi PIN 4 digit untuk kelola stok & harga.
4. **Kartu Stempel Digital (10 Stempel)** berbasis nomor WhatsApp — otomatis `+1` secara atomik (SQLite Transaction) saat kasir menekan **Lunas & Masak**.
5. **Upload Bukti QRIS + Kompresi Browser** serta **Auto-Batal 15 Menit** via `node-cron`.

## Cara Menjalankan Lokal

```bash
cd backend
npm install
npm run build:css
npm run seed
npm start
```

Server berjalan di `http://localhost:3000`:
- **Pelanggan (QR Meja):** `http://localhost:3000/?meja=04`
- **Pelanggan (Pesan Antar WA):** `http://localhost:3000/`
- **Kasir & Dapur (Tablet Landscape):** `http://localhost:3000/cashier` (PIN default: `1234`)
- **Arc Architecture Visualizer:** `http://localhost:3000/arc/` (`1:flows`, `2:iso`, `3:map`, `4:code`)

## Menjalankan Automated Tests

```bash
cd backend
npm test
```

## Konfigurasi `.env` (`backend/.env`)

Lihat `backend/.env.example`:
- `PORT`: Port HTTP server (default `3000`)
- `DB_PATH`: Lokasi file SQLite (default `./data/warkop.db`)
- `DEFAULT_CASHIER_PIN`: PIN default untuk seeder pertama kali (default `1234`)
- `STORE_NAME`: Nama warkop
- `STORE_WA_NUMBER`: Nomor WhatsApp warkop format `628xxx`
- `ORDER_EXPIRE_MINUTES`: Batas menit auto-batal pesanan `pending_payment` (default `15`)

## Ringkasan Deploy ke VPS (Produksi + HTTPS)
Agar **Screen Wake Lock API** dan kamera QR berjalan optimal di browser HP/tablet, gunakan HTTPS (mis. Caddy atau Nginx + Certbot):

1. Salin repo ke VPS, atur `backend/.env` dengan PIN produksi & nomor WA asli.
2. Jalankan `npm ci --omit=dev` (atau `npm install && npm run build:css && npm run seed`).
3. Jalankan server di balik process manager seperti PM2 (`pm2 start server.js --name warkop-app`).
4. Pasang reverse proxy HTTPS (pastikan *WebSocket upgrade headers* diaktifkan untuk `/socket.io/`).
