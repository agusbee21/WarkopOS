import { AppError } from '../utils/errors.js';

export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
    });
  }

  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: 'Format JSON pada request tidak valid.',
      code: 'INVALID_JSON',
    });
  }

  console.error('[ServerError]', err);
  return res.status(500).json({
    error: 'Terjadi kesalahan internal pada server.',
    code: 'INTERNAL_SERVER_ERROR',
  });
}
