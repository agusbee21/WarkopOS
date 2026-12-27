import { AppError } from '../utils/errors.js';

/**
 * Returns store settings, categories, menus, and grouped modifiers in one payload.
 */
export function getCatalog(db) {
  const settingsRows = db
    .prepare(
      `SELECT key, value FROM store_settings WHERE key IN ('store_name', 'store_wa_number')`
    )
    .all();

  const settings = {
    store_name: 'Warkop Seduh Nusantara',
    store_wa_number: '6281234567890',
  };
  for (const row of settingsRows) {
    settings[row.key] = row.value;
  }

  const categories = db
    .prepare('SELECT id, name, sort_order FROM categories ORDER BY sort_order ASC, id ASC')
    .all();

  const menus = db
    .prepare(
      `SELECT id, category_id, name, description, base_price, is_available, image_url
       FROM menus
       ORDER BY id ASC`
    )
    .all();

  const modifiers = db
    .prepare(
      `SELECT id, menu_id, group_name, name, extra_price, is_required
       FROM modifiers
       ORDER BY is_required DESC, id ASC`
    )
    .all();

  const modifiersByMenu = new Map();
  for (const mod of modifiers) {
    if (!modifiersByMenu.has(mod.menu_id)) {
      modifiersByMenu.set(mod.menu_id, []);
    }
    modifiersByMenu.get(mod.menu_id).push({
      id: mod.id,
      group_name: mod.group_name,
      name: mod.name,
      extra_price: mod.extra_price,
      is_required: Boolean(mod.is_required),
    });
  }

  const enrichedMenus = menus.map((menu) => ({
    ...menu,
    is_available: Boolean(menu.is_available),
    modifiers: modifiersByMenu.get(menu.id) ?? [],
  }));

  const menusByCategory = new Map();
  for (const menu of enrichedMenus) {
    if (!menusByCategory.has(menu.category_id)) {
      menusByCategory.set(menu.category_id, []);
    }
    menusByCategory.get(menu.category_id).push(menu);
  }

  const groupedCategories = categories.map((cat) => ({
    ...cat,
    menus: menusByCategory.get(cat.id) ?? [],
  }));

  return {
    store: settings,
    categories: groupedCategories,
    menus: enrichedMenus,
  };
}

/**
 * Updates menu availability and/or base_price.
 */
export function updateMenu(db, menuId, payload) {
  const id = Number(menuId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(400, 'ID menu tidak valid.', 'INVALID_MENU_ID');
  }

  const existing = db.prepare('SELECT * FROM menus WHERE id = ?').get(id);
  if (!existing) {
    throw new AppError(404, 'Menu tidak ditemukan.', 'MENU_NOT_FOUND');
  }

  let nextPrice = existing.base_price;
  let nextAvailable = existing.is_available;

  if (payload.base_price !== undefined) {
    const parsedPrice = Number(payload.base_price);
    if (!Number.isInteger(parsedPrice) || parsedPrice < 0) {
      throw new AppError(
        400,
        'Harga menu harus berupa bilangan bulat non-negatif.',
        'INVALID_PRICE'
      );
    }
    nextPrice = parsedPrice;
  }

  if (payload.is_available !== undefined) {
    if (typeof payload.is_available === 'boolean') {
      nextAvailable = payload.is_available ? 1 : 0;
    } else if (payload.is_available === 0 || payload.is_available === 1) {
      nextAvailable = payload.is_available;
    } else {
      throw new AppError(400, 'Nilai is_available harus boolean atau 0/1.', 'INVALID_AVAILABILITY');
    }
  }

  db.prepare('UPDATE menus SET base_price = ?, is_available = ? WHERE id = ?').run(
    nextPrice,
    nextAvailable,
    id
  );

  const updated = db
    .prepare(
      `SELECT id, category_id, name, description, base_price, is_available, image_url
       FROM menus WHERE id = ?`
    )
    .get(id);

  return {
    ...updated,
    is_available: Boolean(updated.is_available),
  };
}
