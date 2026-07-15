/**
 * Protection CSRF — Double Submit Cookie pattern
 *
 * Fonctionnement :
 *   1. GET /api/csrf-token  → génère un token, le stocke dans un cookie httpOnly
 *      ET le renvoie en JSON pour que le frontend le mette dans un header.
 *   2. Sur chaque mutation (POST/PUT/PATCH/DELETE), le middleware vérifie que
 *      le header X-CSRF-Token correspond au cookie csrf_token.
 *
 * Exceptions : webhooks mobile money (route /api/paiements-mobile/confirmer)
 * et /api/health.
 */
const crypto = require('crypto');

const CSRF_COOKIE = 'csrf_token';
const CSRF_HEADER = 'x-csrf-token';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const BYPASS_PATHS = new Set([
  '/api/paiements-mobile/confirmer',
  '/api/health',
]);

function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

/* Route handler : GET /api/csrf-token */
function csrfTokenHandler(req, res) {
  const token = generateToken();
  const isSecure = process.env.NODE_ENV === 'production';

  res.cookie(CSRF_COOKIE, token, {
    httpOnly: true,
    sameSite: isSecure ? 'strict' : 'lax',
    secure: isSecure,
    maxAge: 4 * 60 * 60 * 1000, // 4 heures
  });

  res.json({ csrfToken: token });
}

/* Middleware de validation CSRF */
function csrfProtect(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  if (BYPASS_PATHS.has(req.path))   return next();

  const cookieToken  = req.cookies?.[CSRF_COOKIE];
  const headerToken  = req.headers[CSRF_HEADER];

  if (!cookieToken || !headerToken) {
    return res.status(403).json({ message: 'Token CSRF manquant.' });
  }

  // Comparaison à temps constant pour éviter les timing attacks
  try {
    const a = Buffer.from(cookieToken,  'hex');
    const b = Buffer.from(headerToken,  'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(403).json({ message: 'Token CSRF invalide.' });
    }
  } catch {
    return res.status(403).json({ message: 'Token CSRF invalide.' });
  }

  next();
}

module.exports = { csrfTokenHandler, csrfProtect };
