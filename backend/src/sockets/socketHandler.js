import { getOrderRoomName } from '../utils/phone.js';

export function setupSocketHandlers(io) {
  io.on('connection', (socket) => {
    socket.on('join_cashier', () => {
      socket.join('cashier');
    });

    socket.on('join_order', (orderCode) => {
      const room = getOrderRoomName(orderCode);
      if (room !== 'order_') {
        socket.join(room);
      }
    });
  });

  return {
    emitNewOrder(order) {
      io.to('cashier').emit('new_order', order);
    },
    emitOrderUpdated(order) {
      const room = getOrderRoomName(order.order_code);
      io.to(room).emit('order_updated', order);
      io.to('cashier').emit('order_updated', order);
    },
    emitMenuUpdated(menu) {
      io.emit('menu_updated', menu);
    },
  };
}
