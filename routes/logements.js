const router = require('express').Router();
const { getAll, getOne, create, update, remove } = require('../controllers/logementController');
const { verifyToken, isAdmin } = require('../middleware/auth');
const upload = require('../middleware/upload');

router.get('/', getAll);
router.get('/:id', getOne);
router.post('/', verifyToken, isAdmin, upload.array('images', 5), create);
router.put('/:id', verifyToken, isAdmin, upload.array('images', 5), update);
router.delete('/:id', verifyToken, isAdmin, remove);

module.exports = router;
