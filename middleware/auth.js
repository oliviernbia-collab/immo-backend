const jwt = require('jsonwebtoken');
require('dotenv').config();

const verifyToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ message: 'Accès refusé. Token manquant.' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(403).json({ message: 'Token invalide ou expiré.' });
  }
};

const isAdmin = (req, res, next) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ message: 'Accès réservé aux administrateurs.' });
  }
  next();
};

const isAdminOrNotaire = (req, res, next) => {
  if (!['admin', 'notaire'].includes(req.user.role)) {
    return res.status(403).json({ message: 'Accès non autorisé.' });
  }
  next();
};

const isNotaire = (req, res, next) => {
  if (!['admin', 'notaire'].includes(req.user.role)) {
    return res.status(403).json({ message: 'Accès réservé aux notaires.' });
  }
  next();
};

const isMarketing = (req, res, next) => {
  if (!['admin', 'marketing'].includes(req.user.role)) {
    return res.status(403).json({ message: 'Accès réservé à l\'équipe marketing.' });
  }
  next();
};

const isConstructeur = (req, res, next) => {
  if (!['admin', 'constructeur'].includes(req.user.role)) {
    return res.status(403).json({ message: 'Accès réservé aux constructeurs.' });
  }
  next();
};

const optionalAuth = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (token) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      req.user = decoded;
    } catch (_) {}
  }
  next();
};

module.exports = { verifyToken, isAdmin, isAdminOrNotaire, isNotaire, isMarketing, isConstructeur, optionalAuth };
