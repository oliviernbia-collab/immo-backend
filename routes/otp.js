const router = require('express').Router();
const { envoyer, verifier, statut } = require('../controllers/otpController');
const { verifyToken } = require('../middleware/auth');
const rateLimit = require('express-rate-limit');

const otpLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5, message: { message: 'Trop de tentatives OTP.' } });

router.post('/envoyer',  otpLimiter, envoyer);   // public (avant login) ou connecté
router.post('/verifier', otpLimiter, verifier);
router.get('/statut',    verifyToken, statut);

module.exports = router;
