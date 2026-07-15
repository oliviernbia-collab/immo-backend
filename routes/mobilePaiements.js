const router = require('express').Router();
const { initier, confirmer, getMine, getEscrow, getStatut } = require('../controllers/mobilePaiementController');
const { verifyToken } = require('../middleware/auth');

router.post('/initier',            verifyToken, initier);
router.post('/confirmer',          confirmer);             // webhook provider (no JWT — HMAC vérifié dans le controller)
router.get('/mes-paiements',       verifyToken, getMine);
router.get('/escrow/:commandeId',  verifyToken, getEscrow);
router.get('/statut/:uuid',        verifyToken, getStatut);

module.exports = router;
