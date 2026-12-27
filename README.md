# WarkopOS — Web Operasional Warkop UMKM

MVP operasional warkop *pay-first* & *real-time* (`Node.js` · `Express` · `SQLite` · `Socket.io` · `Multer` · `node-cron` · `Tailwind CSS`).

| Route | Fungsi |
| :--- | :--- |
| `/?meja=04` | Menu QR Meja, Modifier, QRIS, Tiket & 10 Stempel |
| `/` | Pesan Antar Langsung via WhatsApp (`wa.me`) |
| `/cashier` | Dashboard Kasir 2 Kolom, Audio, Wake Lock, PIN (`1234`) |
| `/arc/` | Architecture & Code Flow Visualizer (`1:flows` · `2:iso` · `3:map` · `4:code`) |

---

## Architecture

```mermaid
flowchart LR
    Cust["HP Pelanggan (Mobile)"]
    Cash["Tablet Kasir (Landscape)"]
    API["Express API :3000"]
    WS["Socket.io Rooms"]
    Multer["Multer (QRIS Upload)"]
    Cron["node-cron (1m)"]
    DB[("SQLite (better-sqlite3)")]

    Cust -->|"REST HTTP"| API
    Cust -->|"Compressed JPG"| Multer
    Cust <-->|"order_A04"| WS
    Cash -->|"PATCH / PIN"| API
    Cash <-->|"cashier"| WS
    Multer --> DB
    API -->|"SQL / TX"| DB
    API -->|"Emit Events"| WS
    Cron -->|"Expire > 15m"| DB
    Cron -->|"Emit Cancel"| WS
```

---

## Real-Time Order & Atomic Stamp Flow

```mermaid
sequenceDiagram
    participant C as HP Pelanggan
    participant S as Express + SQLite
    participant R as Socket.io
    participant K as Tablet Kasir

    K->>R: join("cashier")
    C->>S: POST /api/orders (ID menu & modifier)
    Note over S: Hitung ulang harga dari DB + simpan snapshot
    S-->>C: 201 Created (#A04)
    S->>R: emit("new_order") -> cashier
    R->>K: Kartu muncul + chime.wav
    C->>R: join("order_A04")
    K->>S: PATCH /cashier/orders/:id/confirm
    Note over S: TX: preparing + stamps_count + 1
    S->>R: emit("order_updated") -> order_A04 & cashier
    R->>C: Progress -> Sedang Dibuat + Cap baru
    K->>S: PATCH /cashier/orders/:id/ready
    R->>C: Status -> Siap Diambil
```

---

## Order Lifecycle & Guards

```mermaid
stateDiagram-v2
    [*] --> pending_payment : POST /api/orders
    pending_payment --> preparing : Kasir Lunas (+1 stempel TX)
    pending_payment --> cancelled : Kasir Batal / Cron > 15 mnt
    preparing --> ready : Kasir Selesai & Panggil
    preparing --> cancelled : Kasir Batal
    ready --> [*]
    cancelled --> [*]
```

---

## Database Schema (7 Tables)

```mermaid
erDiagram
    categories ||--o{ menus : has
    menus ||--o{ modifiers : has
    customers ||--o{ orders : places
    orders ||--|{ order_items : contains
    menus ||--o{ order_items : refs

    categories { int id PK }
    menus {
        int id PK
        int base_price
        int is_available
    }
    modifiers {
        int id PK
        int extra_price
        int is_required
    }
    customers {
        int id PK
        text wa_number UK
        int stamps_count
    }
    orders {
        int id PK
        text order_code UK
        text status
        int total_price
    }
    order_items {
        int id PK
        text menu_name_snapshot
        int unit_price_snapshot
        int subtotal
    }
    store_settings { text key PK }
```

---

## Quick Start & Tests

```bash
cd backend
npm install
npm run build:css
npm run seed
npm start
```

```bash
cd backend && npm test
```

- **Tests:** 8/8 passing (`price integrity`, `double-confirm guard`, `PIN 401/200`, `Multer MIME`, `15m auto-cancel`, `Socket.io room isolation`).
- **Env (`backend/.env`):** Lihat `backend/.env.example` (`PORT`, `DB_PATH`, `DEFAULT_CASHIER_PIN`, `STORE_NAME`, `STORE_WA_NUMBER`, `ORDER_EXPIRE_MINUTES`).
