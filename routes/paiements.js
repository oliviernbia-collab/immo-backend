const router = require('express').Router();
const { create, getMine, getAll, validate, cancelPayment, updatePayment, getRecu } = require('../controllers/paiementController');
const { verifyToken, isAdmin } = require('../middleware/auth');
const { checkPaymentFraud } = require('../middleware/antifraud');
const upload = require('../middleware/upload');

router.post('/', verifyToken, upload.single('preuve_paiement'), checkPaymentFraud, create);
router.get('/mes-paiements', verifyToken, getMine);
router.get('/:id/recu',     verifyToken, getRecu);
router.get('/', verifyToken, isAdmin, getAll);
router.put('/:id/valider',  verifyToken, isAdmin, validate);
router.put('/:id',         verifyToken, upload.single('preuve_paiement'), updatePayment);
router.delete('/:id',      verifyToken, cancelPayment);

module.exports = router;
