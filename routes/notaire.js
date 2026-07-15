const router = require('express').Router();
const { getDossiers, getStats, validerDossier } = require('../controllers/notaireController');
const { verifyToken, isNotaire } = require('../middleware/auth');

router.get('/stats',        verifyToken, isNotaire, getStats);
router.get('/dossiers',     verifyToken, isNotaire, getDossiers);
router.put('/dossiers/:id', verifyToken, isNotaire, validerDossier);

module.exports = router;
