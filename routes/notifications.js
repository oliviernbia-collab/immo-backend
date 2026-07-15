const router = require('express').Router();
const { getMine, markRead, markAllRead } = require('../controllers/notificationController');
const { verifyToken } = require('../middleware/auth');

router.get('/',               verifyToken, getMine);
router.put('/:id/lue',        verifyToken, markRead);
router.put('/tout-lire',      verifyToken, markAllRead);

module.exports = router;
