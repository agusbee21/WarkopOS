/**
 * Initializes all 7 core tables for the Warkop operational MVP.
 * Safe to run on every startup (CREATE TABLE IF NOT EXISTS).
 */
export function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS menus (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      base_price INTEGER NOT NULL CHECK (base_price >= 0),
      is_available INTEGER NOT NULL DEFAULT 1 CHECK (is_available IN (0, 1)),
      image_url TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS modifiers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      menu_id INTEGER NOT NULL,
      group_name TEXT NOT NULL,
      name TEXT NOT NULL,
      extra_price INTEGER NOT NULL DEFAULT 0 CHECK (extra_price >= 0),
      is_required INTEGER NOT NULL DEFAULT 0 CHECK (is_required IN (0, 1)),
      UNIQUE (menu_id, group_name, name),
      FOREIGN KEY (menu_id) REFERENCES menus(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      wa_number TEXT NOT NULL UNIQUE,
      stamps_count INTEGER NOT NULL DEFAULT 0 CHECK (stamps_count >= 0),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT NOT NULL UNIQUE,
      table_number TEXT,
      customer_id INTEGER,
      status TEXT NOT NULL DEFAULT 'pending_payment'
        CHECK (status IN ('pending_payment', 'preparing', 'ready', 'cancelled')),
      payment_method TEXT NOT NULL DEFAULT 'cashier'
        CHECK (payment_method IN ('cashier', 'qris')),
      payment_proof_url TEXT,
      total_price INTEGER NOT NULL CHECK (total_price >= 0),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      menu_id INTEGER NOT NULL,
      menu_name_snapshot TEXT NOT NULL,
      unit_price_snapshot INTEGER NOT NULL CHECK (unit_price_snapshot >= 0),
      modifiers_snapshot_json TEXT NOT NULL DEFAULT '[]',
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      notes TEXT NOT NULL DEFAULT '',
      subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (menu_id) REFERENCES menus(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS store_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_menus_category ON menus(category_id);
    CREATE INDEX IF NOT EXISTS idx_modifiers_menu ON modifiers(menu_id);
    CREATE INDEX IF NOT EXISTS idx_orders_status_created ON orders(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
  `);
}
