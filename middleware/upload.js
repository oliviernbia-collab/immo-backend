const multer  = require('multer');
const path    = require('path');
const fs      = require('fs');
const { v4: uuidv4 } = require('uuid');
const sharp   = require('sharp');

const UPLOADS_DIR = path.join(__dirname, '../uploads');

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename:    (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${uuidv4()}${ext}`);
  },
});

const fileFilter = (req, file, cb) => {
  const allowed = ['.jpg', '.jpeg', '.png', '.pdf', '.webp'];
  const ext = path.extname(file.originalname).toLowerCase();
  if (allowed.includes(ext)) {
    cb(null, true);
  } else {
    cb(new Error('Format non supporté. Utilisez JPG, PNG, WEBP ou PDF.'), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB max
});

/**
 * Middleware de compression après multer.
 * Compresse les images JPEG/PNG/WEBP à 80% qualité, max 1400px.
 * Les PDF ne sont pas traités.
 */
async function compressImage(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) return;

  const tmpPath = filePath + '.tmp';
  await sharp(filePath)
    .resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 80 })
    .toFile(tmpPath);

  fs.renameSync(tmpPath, filePath);
}

function withCompression(multerMiddleware) {
  return async (req, res, next) => {
    multerMiddleware(req, res, async (err) => {
      if (err) return next(err);
      try {
        const files = req.files
          ? (Array.isArray(req.files) ? req.files : Object.values(req.files).flat())
          : (req.file ? [req.file] : []);

        await Promise.all(files.map(f => compressImage(f.path)));
        next();
      } catch (compressErr) {
        console.error('[upload] Compression error:', compressErr.message);
        next(); // ne pas bloquer si la compression échoue
      }
    });
  };
}

module.exports = upload;
module.exports.withCompression = withCompression;
