import { AppError } from './errors.js';

/**
 * Normalizes Indonesian WhatsApp numbers into canonical `628xxxxxxxx` format.
 * Returns null if raw input is empty/whitespace.
 */
export function normalizeWaNumber(raw) {
  if (raw === undefined || raw === null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;

  let digits = trimmed.replace(/\D/g, '');
  if (digits.startsWith('0')) {
    digits = `62${digits.slice(1)}`;
  } else if (digits.startsWith('8')) {
    digits = `62${digits}`;
  }

  if (!digits.startsWith('62') || digits.length < 10 || digits.length > 15) {
    throw new AppError(
      400,
      'Format nomor WhatsApp tidak valid. Gunakan format 08xxx atau 628xxx.',
      'INVALID_WA_NUMBER'
    );
  }

  return digits;
}

/**
 * Normalizes order codes so both `A04`, `#A04`, and `a04` resolve to `#A04`.
 */
export function normalizeOrderCode(raw) {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/^#/, '')
    .toUpperCase();
  return cleaned ? `#${cleaned}` : '';
}

/**
 * Returns the Socket.io room name for a given order code (e.g. `#A04` -> `order_A04`).
 */
export function getOrderRoomName(orderCode) {
  const stripped = String(orderCode ?? '')
    .trim()
    .replace(/^#/, '')
    .toUpperCase();
  return `order_${stripped}`;
}
