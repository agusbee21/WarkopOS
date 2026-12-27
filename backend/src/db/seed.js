import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { createDatabase } from './connection.js';
import { initSchema } from './schema.js';

const SEED_CATEGORIES = [
  { name: 'Kopi & Seduhan', sort_order: 1 },
  { name: 'Minuman Segar & Susu', sort_order: 2 },
  { name: 'Indomie & Makanan Berat', sort_order: 3 },
  { name: 'Roti Bakar & Camilan', sort_order: 4 },
];

const SEED_MENUS = [
  {
    category: 'Kopi & Seduhan',
    name: 'Kopi Tubruk Robusta',
    description: 'Seduhan kopi robusta Lampung giling halus, pekat dan wangi.',
    base_price: 8000,
    modifiers: [
      { group_name: 'Penyajian', name: 'Panas', extra_price: 0, is_required: 1 },
      { group_name: 'Penyajian', name: 'Es', extra_price: 2000, is_required: 1 },
      { group_name: 'Gula', name: 'Normal', extra_price: 0, is_required: 1 },
      { group_name: 'Gula', name: 'Sedikit Gula', extra_price: 0, is_required: 1 },
      { group_name: 'Gula', name: 'Tanpa Gula', extra_price: 0, is_required: 1 },
      { group_name: 'Tambahan', name: 'Susu Kental Manis', extra_price: 2000, is_required: 0 },
    ],
  },
  {
    category: 'Kopi & Seduhan',
    name: 'Kopi Susu Gula Aren',
    description: 'Kopi hitam tubruk saring, susu creamy, dan sirup aren asli.',
    base_price: 14000,
    modifiers: [
      { group_name: 'Penyajian', name: 'Es', extra_price: 0, is_required: 1 },
      { group_name: 'Penyajian', name: 'Panas', extra_price: 0, is_required: 1 },
      { group_name: 'Tambahan', name: 'Extra Shot Kopi', extra_price: 4000, is_required: 0 },
      { group_name: 'Tambahan', name: 'Less Ice', extra_price: 0, is_required: 0 },
    ],
  },
  {
    category: 'Kopi & Seduhan',
    name: 'Susu Jahe Merah',
    description: 'Jahe merah bakar geprek diseduh hangat dengan susu kental manis.',
    base_price: 10000,
    modifiers: [
      { group_name: 'Penyajian', name: 'Panas', extra_price: 0, is_required: 1 },
      { group_name: 'Penyajian', name: 'Hangat', extra_price: 0, is_required: 1 },
      { group_name: 'Tambahan', name: 'Tambah Madu', extra_price: 3000, is_required: 0 },
    ],
  },
  {
    category: 'Minuman Segar & Susu',
    name: 'Teh Tarik Warkop',
    description: 'Teh melati pekat ditarik dengan susu kental manis hingga berbusa.',
    base_price: 10000,
    modifiers: [
      { group_name: 'Penyajian', name: 'Es', extra_price: 0, is_required: 1 },
      { group_name: 'Penyajian', name: 'Panas', extra_price: 0, is_required: 1 },
      { group_name: 'Tambahan', name: 'Cincau Hitam', extra_price: 3000, is_required: 0 },
    ],
  },
  {
    category: 'Minuman Segar & Susu',
    name: 'Es Teh Manis Jumbo',
    description: 'Teh seduh segar porsi gelas besar, pelepas dahaga.',
    base_price: 5000,
    modifiers: [
      { group_name: 'Penyajian', name: 'Es', extra_price: 0, is_required: 1 },
      { group_name: 'Penyajian', name: 'Panas', extra_price: 0, is_required: 1 },
      { group_name: 'Gula', name: 'Manis', extra_price: 0, is_required: 1 },
      { group_name: 'Gula', name: 'Tawar', extra_price: 0, is_required: 1 },
    ],
  },
  {
    category: 'Minuman Segar & Susu',
    name: 'Es Jeruk Peras Murni',
    description: 'Perasan jeruk pontianak segar tanpa pemanis buatan.',
    base_price: 9000,
    modifiers: [
      { group_name: 'Penyajian', name: 'Es', extra_price: 0, is_required: 1 },
      { group_name: 'Penyajian', name: 'Hangat', extra_price: 0, is_required: 1 },
    ],
  },
  {
    category: 'Indomie & Makanan Berat',
    name: 'Indomie Goreng Spesial',
    description: 'Indomie goreng legendaris dengan taburan bawang goreng dan sawi.',
    base_price: 10000,
    modifiers: [
      { group_name: 'Level Pedas', name: 'Tidak Pedas', extra_price: 0, is_required: 1 },
      { group_name: 'Level Pedas', name: 'Sedang (2 Rawit)', extra_price: 0, is_required: 1 },
      { group_name: 'Level Pedas', name: 'Pedas Pol (5 Rawit)', extra_price: 1000, is_required: 1 },
      { group_name: 'Topping', name: 'Telur Ceplok Setengah Matang', extra_price: 4000, is_required: 0 },
      { group_name: 'Topping', name: 'Telur Orak-Arik', extra_price: 4000, is_required: 0 },
      { group_name: 'Topping', name: 'Kornet Sapi', extra_price: 5000, is_required: 0 },
      { group_name: 'Topping', name: 'Keju Parut', extra_price: 4000, is_required: 0 },
      { group_name: 'Topping', name: 'Double Mie', extra_price: 6000, is_required: 0 },
    ],
  },
  {
    category: 'Indomie & Makanan Berat',
    name: 'Indomie Kuah Soto',
    description: 'Indomie kuah hangat gurih dengan sawi hijau dan jeruk nipis.',
    base_price: 10000,
    modifiers: [
      { group_name: 'Level Pedas', name: 'Tidak Pedas', extra_price: 0, is_required: 1 },
      { group_name: 'Level Pedas', name: 'Sedang', extra_price: 0, is_required: 1 },
      { group_name: 'Level Pedas', name: 'Pedas Pol', extra_price: 1000, is_required: 1 },
      { group_name: 'Topping', name: 'Telur Rebus', extra_price: 4000, is_required: 0 },
      { group_name: 'Topping', name: 'Kornet Sapi', extra_price: 5000, is_required: 0 },
      { group_name: 'Topping', name: 'Keju Parut', extra_price: 4000, is_required: 0 },
    ],
  },
  {
    category: 'Indomie & Makanan Berat',
    name: 'Indomie Bangladesh Nyemek',
    description: 'Indomie nyemek berbumbu rempah khas Medan, creamy dan gurih.',
    base_price: 15000,
    modifiers: [
      { group_name: 'Level Pedas', name: 'Sedang', extra_price: 0, is_required: 1 },
      { group_name: 'Level Pedas', name: 'Pedas Pol', extra_price: 1000, is_required: 1 },
      { group_name: 'Topping', name: 'Telur Setengah Matang', extra_price: 4000, is_required: 0 },
      { group_name: 'Topping', name: 'Sosis Bakar', extra_price: 5000, is_required: 0 },
    ],
  },
  {
    category: 'Roti Bakar & Camilan',
    name: 'Roti Bakar Cokelat Keju',
    description: 'Roti tebal panggang mentega dengan meses cokelat dan keju parut.',
    base_price: 13000,
    modifiers: [
      { group_name: 'Topping', name: 'Extra Keju', extra_price: 4000, is_required: 0 },
      { group_name: 'Topping', name: 'Extra Susu Kental Manis', extra_price: 2000, is_required: 0 },
      { group_name: 'Topping', name: 'Selai Kacang', extra_price: 3000, is_required: 0 },
    ],
  },
  {
    category: 'Roti Bakar & Camilan',
    name: 'Pancong Lumer Setengah Matang',
    description: 'Kue pancong hangat lumer di tengah, nikmat ditemani kopi hitam.',
    base_price: 12000,
    modifiers: [
      { group_name: 'Kematangan', name: 'Setengah Matang (Lumer)', extra_price: 0, is_required: 1 },
      { group_name: 'Kematangan', name: 'Matang Penuh', extra_price: 0, is_required: 1 },
      { group_name: 'Topping', name: 'Cokelat Meses', extra_price: 2000, is_required: 0 },
      { group_name: 'Topping', name: 'Keju Parut', extra_price: 3000, is_required: 0 },
      { group_name: 'Topping', name: 'Matcha Glaze', extra_price: 4000, is_required: 0 },
    ],
  },
  {
    category: 'Roti Bakar & Camilan',
    name: 'Pisang Bakar Cokelat Susu',
    description: 'Pisang kepok matang dibakar mentega dengan taburan cokelat susu.',
    base_price: 11000,
    modifiers: [
      { group_name: 'Topping', name: 'Keju Parut', extra_price: 3000, is_required: 0 },
      { group_name: 'Topping', name: 'Saus Karamel', extra_price: 3000, is_required: 0 },
    ],
  },
];

/**
 * Idempotent database seeder. Safe to run multiple times without duplicating rows.
 */
export function seedDatabase(db, options = {}) {
  const defaultPin = String(options.defaultPin ?? process.env.DEFAULT_CASHIER_PIN ?? '1234');
  const storeName = options.storeName ?? process.env.STORE_NAME ?? 'Warkop Seduh Nusantara';
  const storeWa = options.storeWa ?? process.env.STORE_WA_NUMBER ?? '6281234567890';

  const insertCategory = db.prepare(`
    INSERT INTO categories (name, sort_order)
    VALUES (@name, @sort_order)
    ON CONFLICT(name) DO UPDATE SET sort_order = excluded.sort_order
  `);
  const findCategory = db.prepare('SELECT id FROM categories WHERE name = ?');

  const insertMenu = db.prepare(`
    INSERT INTO menus (category_id, name, description, base_price, is_available, image_url)
    VALUES (@category_id, @name, @description, @base_price, 1, '')
    ON CONFLICT(name) DO NOTHING
  `);
  const findMenu = db.prepare('SELECT id FROM menus WHERE name = ?');

  const insertModifier = db.prepare(`
    INSERT INTO modifiers (menu_id, group_name, name, extra_price, is_required)
    VALUES (@menu_id, @group_name, @name, @extra_price, @is_required)
    ON CONFLICT(menu_id, group_name, name) DO NOTHING
  `);

  const insertSetting = db.prepare(`
    INSERT INTO store_settings (key, value)
    VALUES (@key, @value)
    ON CONFLICT(key) DO NOTHING
  `);

  const runSeed = db.transaction(() => {
    const categoryIdByName = new Map();
    for (const cat of SEED_CATEGORIES) {
      insertCategory.run(cat);
      const row = findCategory.get(cat.name);
      categoryIdByName.set(cat.name, row.id);
    }

    for (const item of SEED_MENUS) {
      const categoryId = categoryIdByName.get(item.category);
      insertMenu.run({
        category_id: categoryId,
        name: item.name,
        description: item.description,
        base_price: item.base_price,
      });
      const menuRow = findMenu.get(item.name);

      for (const mod of item.modifiers) {
        insertModifier.run({
          menu_id: menuRow.id,
          group_name: mod.group_name,
          name: mod.name,
          extra_price: mod.extra_price,
          is_required: mod.is_required,
        });
      }
    }

    const pinHash = bcrypt.hashSync(defaultPin, 10);
    insertSetting.run({ key: 'cashier_pin_hash', value: pinHash });
    insertSetting.run({ key: 'store_name', value: storeName });
    insertSetting.run({ key: 'store_wa_number', value: storeWa });
  });

  runSeed();
}

// Run directly when executed via `node src/db/seed.js`
const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === currentFile) {
  const dbPath = process.env.DB_PATH || './data/warkop.db';
  const db = createDatabase(dbPath);
  initSchema(db);
  seedDatabase(db);
  const menuCount = db.prepare('SELECT COUNT(*) AS total FROM menus').get().total;
  const modCount = db.prepare('SELECT COUNT(*) AS total FROM modifiers').get().total;
  console.log(`Seed selesai: ${menuCount} menu & ${modCount} modifier tersimpan di ${dbPath}`);
  db.close();
}
