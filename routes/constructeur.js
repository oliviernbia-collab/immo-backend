const router = require('express').Router();
const ctrl = require('../controllers/constructeurController');
const { verifyToken, isConstructeur } = require('../middleware/auth');

router.get('/stats',          verifyToken, isConstructeur, ctrl.getStats);
router.get('/logements',      verifyToken, isConstructeur, ctrl.getLogements);
router.get('/logements/:id',  verifyToken, isConstructeur, ctrl.getLogement);
router.put('/logements/:id',  verifyToken, isConstructeur, ctrl.updateStatut);

module.exports = router;
