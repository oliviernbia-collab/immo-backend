const router = require('express').Router();
const ctrl = require('../controllers/antifraudController');
const { verifyToken, isAdmin } = require('../middleware/auth');

router.get('/alerts',          verifyToken, isAdmin, ctrl.getAlerts);
router.get('/stats',           verifyToken, isAdmin, ctrl.getStats);
router.put('/alerts/:id',      verifyToken, isAdmin, ctrl.traitAlert);
router.get('/scores',          verifyToken, isAdmin, ctrl.getScores);
router.get('/blacklist',       verifyToken, isAdmin, ctrl.getBlacklist);
router.delete('/blacklist/:ip',verifyToken, isAdmin, ctrl.removeFromBlacklist);

module.exports = router;
