const router = require('express').Router();
const { createMessage, getMessages, getUserMessages, markAsRead, sendReply, deleteMessage, deleteUserMessage } = require('../controllers/contactController');
const { verifyToken, isAdmin, optionalAuth } = require('../middleware/auth');

// Utilisateur connecté — ses propres messages (AVANT les routes génériques /:id)
router.get('/mes-messages',        verifyToken, getUserMessages);
router.delete('/mes-messages/:id', verifyToken, deleteUserMessage);

// Public — tout visiteur peut envoyer un message (user_id sauvegardé si connecté)
router.post('/', optionalAuth, createMessage);

// Admin uniquement
router.get('/',              verifyToken, isAdmin, getMessages);
router.put('/:id/lu',        verifyToken, isAdmin, markAsRead);
router.put('/:id/reponse',   verifyToken, isAdmin, sendReply);
router.delete('/:id',        verifyToken, isAdmin, deleteMessage);

module.exports = router;
