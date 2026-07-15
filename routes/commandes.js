const router = require('express').Router();
const { create, getMine, getMesBiens, getOne, getAll, updateStatut, getDocument, getEcheancier } = require('../controllers/commandeController');
const { verifyToken, isAdmin } = require('../middleware/auth');

router.post('/', verifyToken, create);
router.get('/mes-commandes', verifyToken, getMine);
router.get('/mes-biens',     verifyToken, getMesBiens);
router.get('/:id', verifyToken, getOne);
router.get('/', verifyToken, isAdmin, getAll);
router.put('/:id/statut',         verifyToken, isAdmin, updateStatut);
router.get('/:id/doc/:type',       verifyToken, getDocument);
router.get('/:id/echeancier',     verifyToken, getEcheancier);

module.exports = router;
