const router = require('express').Router();
const ctrl = require('../controllers/kycController');
const { verifyToken, isAdmin } = require('../middleware/auth');
const upload = require('../middleware/upload');

router.post('/upload',           verifyToken, upload.single('document'), ctrl.upload);
router.get('/mon-kyc',           verifyToken, ctrl.getMyKyc);
router.delete('/mon-kyc/:id',    verifyToken, ctrl.deleteMyDocument);
router.get('/admin',             verifyToken, isAdmin, ctrl.getAdmin);
router.get('/admin/dossiers',    verifyToken, isAdmin, ctrl.getAdminDossiers);
router.put('/admin/:id',         verifyToken, isAdmin, ctrl.validate);

module.exports = router;
