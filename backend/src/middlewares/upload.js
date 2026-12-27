import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { AppError } from '../utils/errors.js';

const ALLOWED_MIME_TO_EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const MAX_FILE_SIZE_BYTES = 3 * 1024 * 1024; // 3 MB

export function createQrisUploadMiddleware(uploadDir) {
  fs.mkdirSync(uploadDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, uploadDir);
    },
    filename: (_req, file, cb) => {
      const ext = ALLOWED_MIME_TO_EXT[file.mimetype] || '.jpg';
      const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
      cb(null, `qris-${unique}${ext}`);
    },
  });

  const uploader = multer({
    storage,
    limits: {
      fileSize: MAX_FILE_SIZE_BYTES,
      files: 1,
    },
    fileFilter: (_req, file, cb) => {
      if (!ALLOWED_MIME_TO_EXT[file.mimetype]) {
        return cb(
          new AppError(
            400,
            'Format bukti transfer harus berupa gambar JPG, PNG, atau WEBP.',
            'INVALID_FILE_TYPE'
          )
        );
      }
      return cb(null, true);
    },
  });

  return function handleQrisUpload(fieldName = 'proof') {
    const single = uploader.single(fieldName);
    return (req, res, next) => {
      single(req, res, (err) => {
        if (!err) return next();
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            return next(
              new AppError(
                400,
                'Ukuran gambar bukti QRIS maksimal 3 MB.',
                'FILE_TOO_LARGE'
              )
            );
          }
          return next(new AppError(400, `Gagal mengunggah file: ${err.message}`, 'UPLOAD_ERROR'));
        }
        return next(err);
      });
    };
  };
}

export function buildPublicUploadPath(filename) {
  return `/uploads/${path.basename(filename)}`;
}
