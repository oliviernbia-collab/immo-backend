const router = require('express').Router();
const pool = require('../config/db');
const { verifyToken, isAdmin } = require('../middleware/auth');

/* GET /api/messages/rooms — admin : toutes les rooms actives */
router.get('/rooms', verifyToken, isAdmin, async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT cm.room_id,
             u.prenom, u.nom, u.email,
             COUNT(CASE WHEN cm.lu = FALSE AND cm.sender_role != 'admin' THEN 1 END) AS non_lus,
             MAX(cm.created_at) AS dernier_message
      FROM chat_messages cm
      LEFT JOIN users u ON cm.sender_id = u.id AND cm.sender_role = 'client'
      WHERE cm.room_id LIKE 'support:%'
      GROUP BY cm.room_id
      ORDER BY dernier_message DESC
      LIMIT 50
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
});

/* GET /api/messages/:roomId — historique d'une room */
router.get('/:roomId', verifyToken, async (req, res) => {
  try {
    const { roomId } = req.params;
    // Un client ne peut voir que sa propre room
    if (req.user.role !== 'admin' && roomId !== `support:${req.user.id}`) {
      return res.status(403).json({ message: 'Accès non autorisé.' });
    }
    const [rows] = await pool.query(
      'SELECT * FROM chat_messages WHERE room_id = ? ORDER BY created_at ASC LIMIT 200',
      [roomId]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
});

module.exports = router;
