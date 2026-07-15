const router = require('express').Router();
const {
  getStats, getUsers, updateUser, deleteUser,
  createUser, createPaiementManuel, createCommandeManuelle, getJournal
} = require('../controllers/adminController');
const { verifyToken, isAdmin, isMarketing } = require('../middleware/auth');

router.get('/stats',                   verifyToken, isMarketing, getStats);
router.get('/users',                   verifyToken, isAdmin, getUsers);
router.post('/users',                  verifyToken, isAdmin, createUser);
router.put('/users/:id',               verifyToken, isAdmin, updateUser);
router.delete('/users/:id',            verifyToken, isAdmin, deleteUser);
router.post('/paiements/manuel',       verifyToken, isAdmin, createPaiementManuel);
router.post('/commandes/manuelle',     verifyToken, isAdmin, createCommandeManuelle);

router.get('/journal',                 verifyToken, isAdmin, getJournal);

module.exports = router;
