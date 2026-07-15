const router = require('express').Router();
const { getAll, getMine, create, update, remove } = require('../controllers/rendezVousController');
const { verifyToken, isNotaire } = require('../middleware/auth');

router.get('/mes-rdv', verifyToken, getMine);
router.get('/',        verifyToken, isNotaire, getAll);
router.post('/',       verifyToken, isNotaire, create);
router.put('/:id',     verifyToken, isNotaire, update);
router.delete('/:id',  verifyToken, isNotaire, remove);

module.exports = router;
