import 'dotenv/config';
import { createDatabase } from './src/db/connection.js';
import { initSchema } from './src/db/schema.js';
import { seedDatabase } from './src/db/seed.js';
import { createApp } from './src/app.js';
import { startAutoCancelJob } from './src/jobs/autoCancelJob.js';

const PORT = Number(process.env.PORT || 3000);
const DB_PATH = process.env.DB_PATH || './data/warkop.db';
const ORDER_EXPIRE_MINUTES = Number(process.env.ORDER_EXPIRE_MINUTES || 15);

const db = createDatabase(DB_PATH);
initSchema(db);
seedDatabase(db);

const { server, socketBus } = createApp({ db });
const cronTask = startAutoCancelJob(db, socketBus, ORDER_EXPIRE_MINUTES);

server.listen(PORT, () => {
  console.log(`Server Warkop aktif di http://localhost:${PORT}`);
  console.log(`- Pelanggan (QR Meja)  : http://localhost:${PORT}/?meja=04`);
  console.log(`- Pelanggan (Antar WA) : http://localhost:${PORT}/`);
  console.log(`- Kasir & Dapur        : http://localhost:${PORT}/cashier`);
});

function gracefulShutdown() {
  console.log('\nMenutup server dengan aman...');
  cronTask.stop();
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);
