import crypto from 'node:crypto';
import { AppError } from '../utils/errors.js';

const DEFAULT_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export function createCashierSessionManager(ttlMs = DEFAULT_TTL_MS) {
  const sessions = new Map();

  function issueToken() {
    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, Date.now() + ttlMs);
    return token;
  }

  function verifyToken(token) {
    if (!token) return false;
    const expiresAt = sessions.get(token);
    if (!expiresAt) return false;
    if (Date.now() > expiresAt) {
      sessions.delete(token);
      return false;
    }
    return true;
  }

  function requireCashierAuth(req, _res, next) {
    const headerToken = req.get('x-cashier-token');
    if (!verifyToken(headerToken)) {
      return next(
        new AppError(
          401,
          'Akses kasir membutuhkan verifikasi PIN terlebih dahulu.',
          'CASHIER_AUTH_REQUIRED'
        )
      );
    }
    return next();
  }

  return {
    issueToken,
    verifyToken,
    requireCashierAuth,
  };
}
