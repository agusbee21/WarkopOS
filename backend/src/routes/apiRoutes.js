import express from 'express';
import bcrypt from 'bcryptjs';
import { AppError } from '../utils/errors.js';
import { getCatalog, updateMenu } from '../services/menuService.js';
import {
  cancelOrder,
  confirmOrder,
  createOrder,
  getCashierOrders,
  getOrderByCode,
  markOrderReady,
} from '../services/orderService.js';
import { buildPublicUploadPath } from '../middlewares/upload.js';

export function createApiRouter({ db, socketBus, cashierAuth, uploadQris }) {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // Public: Menu catalog (categories + menus + modifiers + public store info)
  router.get('/menus', (_req, res) => {
    const catalog = getCatalog(db);
    res.json(catalog);
  });

  // Public: Upload QRIS transfer screenshot
  router.post('/uploads/qris', uploadQris('proof'), (req, res, next) => {
    if (!req.file) {
      return next(new AppError(400, 'File bukti transfer QRIS wajib diunggah.', 'FILE_REQUIRED'));
    }
    return res.status(201).json({
      url: buildPublicUploadPath(req.file.filename),
      filename: req.file.filename,
    });
  });

  // Public: Create new customer order (server recalculates total price)
  router.post('/orders', (req, res) => {
    const order = createOrder(db, req.body);
    socketBus.emitNewOrder(order);
    res.status(201).json(order);
  });

  // Public: Fetch order status + latest customer stamp count
  router.get('/orders/:order_code', (req, res) => {
    const order = getOrderByCode(db, req.params.order_code);
    res.json(order);
  });

  // Cashier: List active (or ready/all) orders
  router.get('/cashier/orders', (req, res) => {
    const status = req.query.status || 'active';
    const orders = getCashierOrders(db, status);
    res.json({ orders });
  });

  // Cashier: Confirm payment -> preparing + atomic +1 stamp
  router.patch('/cashier/orders/:id/confirm', (req, res) => {
    const updated = confirmOrder(db, req.params.id);
    socketBus.emitOrderUpdated(updated);
    res.json(updated);
  });

  // Cashier: Mark preparing -> ready
  router.patch('/cashier/orders/:id/ready', (req, res) => {
    const updated = markOrderReady(db, req.params.id);
    socketBus.emitOrderUpdated(updated);
    res.json(updated);
  });

  // Cashier: Cancel order
  router.patch('/cashier/orders/:id/cancel', (req, res) => {
    const updated = cancelOrder(db, req.params.id);
    socketBus.emitOrderUpdated(updated);
    res.json(updated);
  });

  // Cashier: Verify 4-digit PIN (bcryptjs) and return short-lived session token
  router.post('/cashier/verify-pin', (req, res, next) => {
    const pin = String(req.body?.pin ?? '').trim();
    if (!/^\d{4}$/.test(pin)) {
      return next(new AppError(400, 'PIN kasir harus terdiri dari 4 digit angka.', 'INVALID_PIN_FORMAT'));
    }

    const row = db
      .prepare("SELECT value FROM store_settings WHERE key = 'cashier_pin_hash'")
      .get();

    if (!row || !bcrypt.compareSync(pin, row.value)) {
      return next(new AppError(401, 'PIN kasir salah. Silakan coba lagi.', 'INVALID_PIN'));
    }

    const token = cashierAuth.issueToken();
    return res.json({ verified: true, token });
  });

  // Cashier (PIN-protected): Update menu price or availability
  router.patch('/cashier/menus/:id', cashierAuth.requireCashierAuth, (req, res) => {
    const updated = updateMenu(db, req.params.id, req.body);
    socketBus.emitMenuUpdated(updated);
    res.json(updated);
  });

  return router;
}
