/**
 * Middleware anti-fraude — s'injecte sur les routes sensibles
 */
const antifraud = require('../services/antifraudService');

/* Bloquer les IPs blacklistées */
const blockBlacklisted = async (req, res, next) => {
  const ip = req.ip || req.connection.remoteAddress;
  const blocked = await antifraud.isIpBlacklisted(ip);
  if (blocked) {
    return res.status(403).json({ message: 'Accès refusé. Votre adresse IP a été temporairement bloquée.' });
  }
  next();
};

/* Vérifier abus sur les paiements */
const checkPaymentFraud = async (req, res, next) => {
  if (!req.user || !req.body) return next();
  const { montant, commande_id } = req.body;
  const userId = req.user.id;

  const [vitesse, montantSusp] = await Promise.all([
    antifraud.checkTransactionSpeed({ userId, commandeId: commande_id }),
    antifraud.checkMontantAnormal({ userId, montant, commandeId: commande_id }),
  ]);

  // Bloquer si vitesse suspecte ET montant normal
  if (vitesse) {
    return res.status(429).json({
      message: 'Trop de transactions en peu de temps. Veuillez patienter quelques minutes.',
      code: 'FRAUD_SPEED',
    });
  }
  // Avertir (sans bloquer) si montant anormal
  if (montantSusp) {
    req.fraudWarning = 'Montant inhabituel — transaction signalée pour vérification.';
  }
  next();
};

/* Attacher le score de confiance utilisateur */
const attachUserScore = async (req, res, next) => {
  if (req.user?.id) {
    req.userScore = await antifraud.getUserScore(req.user.id);
  }
  next();
};

module.exports = { blockBlacklisted, checkPaymentFraud, attachUserScore };
