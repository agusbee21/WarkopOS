import cron from 'node-cron';
import { cancelExpiredOrders } from '../services/orderService.js';

/**
 * Starts a cron job running every minute to auto-cancel unpaid orders
 * older than `expireMinutes` and notify connected clients.
 */
export function startAutoCancelJob(db, socketBus, expireMinutes = 15) {
  const task = cron.schedule('* * * * *', () => {
    try {
      const cancelledOrders = cancelExpiredOrders(db, expireMinutes);
      for (const order of cancelledOrders) {
        socketBus.emitOrderUpdated(order);
        console.log(`[AutoCancel] Pesanan ${order.order_code} dibatalkan otomatis (melewati ${expireMinutes} menit).`);
      }
    } catch (err) {
      console.error('[AutoCancel] Gagal menjalankan pengecekan pesanan kedaluwarsa:', err);
    }
  });

  return task;
}
