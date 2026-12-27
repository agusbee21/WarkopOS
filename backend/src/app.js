import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { Server as SocketIOServer } from 'socket.io';
import { createCashierSessionManager } from './middlewares/auth.js';
import { createQrisUploadMiddleware } from './middlewares/upload.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { setupSocketHandlers } from './sockets/socketHandler.js';
import { createApiRouter } from './routes/apiRoutes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_FRONTEND_DIR = path.resolve(__dirname, '../..', 'frontend');
const DEFAULT_UPLOADS_DIR = path.resolve(__dirname, '..', 'uploads');

export function createApp({
  db,
  frontendDir = DEFAULT_FRONTEND_DIR,
  uploadsDir = DEFAULT_UPLOADS_DIR,
}) {
  const app = express();
  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    cors: { origin: '*' },
  });

  const socketBus = setupSocketHandlers(io);
  const cashierAuth = createCashierSessionManager();
  const uploadQris = createQrisUploadMiddleware(uploadsDir);

  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  // Uploaded QRIS transfer screenshots
  app.use('/uploads', express.static(uploadsDir));

  // REST API routes
  app.use(
    '/api',
    createApiRouter({
      db,
      socketBus,
      cashierAuth,
      uploadQris,
    })
  );

  // Static Frontend (Customer, Cashier, & /arc Visualizer)
  app.get(['/arc', '/arc/'], (_req, res) => {
    res.redirect('/arc/index.html');
  });
  app.use(express.static(frontendDir));
  app.get('/cashier', (_req, res) => {
    res.sendFile(path.join(frontendDir, 'cashier.html'));
  });
  app.get('/', (_req, res) => {
    res.sendFile(path.join(frontendDir, 'index.html'));
  });

  app.use(errorHandler);

  return { app, server, io, socketBus };
}
