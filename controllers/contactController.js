const pool = require('../config/db');
const { createNotification } = require('./notificationController');
const emailService = require('../utils/emailService');

async function ensureTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS contact_messages (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NULL,
      nom VARCHAR(150) NOT NULL,
      email VARCHAR(150) NOT NULL,
      telephone VARCHAR(30),
      sujet VARCHAR(255) NOT NULL,
      message TEXT NOT NULL,
      lu TINYINT(1) DEFAULT 0,
      reponse TEXT DEFAULT NULL,
      repondu_at TIMESTAMP NULL DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  for (const sql of [
    "ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS reponse TEXT DEFAULT NULL",
    "ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS repondu_at TIMESTAMP NULL DEFAULT NULL",
    "ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS user_id INT NULL",
  ]) {
    try { await pool.query(sql); } catch (_) {}
  }
}
ensureTable();

/* POST /api/contact — public (user_id optionnel si connecté) */
const createMessage = async (req, res) => {
  try {
    const { nom, email, telephone, sujet, message } = req.body;
    if (!nom || !email || !sujet || !message) {
      return res.status(400).json({ message: 'Champs obligatoires manquants.' });
    }
    const userId = req.user?.id || null;
    await pool.query(
      'INSERT INTO contact_messages (user_id, nom, email, telephone, sujet, message) VALUES (?, ?, ?, ?, ?, ?)',
      [userId, nom.trim(), email.trim(), telephone?.trim() || null, sujet.trim(), message.trim()]
    );
    res.status(201).json({ message: 'Message envoyé avec succès.' });
  } catch (err) {
    console.error('createMessage:', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* GET /api/contact/mes-messages — utilisateur connecté */
const getUserMessages = async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM contact_messages WHERE user_id = ? ORDER BY created_at DESC',
      [req.user.id]
    );
    res.json(rows);
  } catch (err) {
    console.error('getUserMessages:', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* GET /api/contact — admin */
const getMessages = async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT cm.*,
             u.role        AS user_role,
             u.prenom      AS user_prenom,
             u.nom         AS user_nom_compte
      FROM contact_messages cm
      LEFT JOIN users u ON cm.user_id = u.id
      ORDER BY cm.created_at DESC
    `);
    res.json(rows);
  } catch (err) {
    console.error('getMessages:', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* PUT /api/contact/:id/lu — admin */
const markAsRead = async (req, res) => {
  try {
    await pool.query('UPDATE contact_messages SET lu = 1 WHERE id = ?', [req.params.id]);
    res.json({ message: 'Message marqué comme lu.' });
  } catch (err) {
    console.error('markAsRead:', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* PUT /api/contact/:id/reponse — admin */
const sendReply = async (req, res) => {
  try {
    const { reponse } = req.body;
    if (!reponse?.trim()) {
      return res.status(400).json({ message: 'La réponse ne peut pas être vide.' });
    }

    // Récupérer le message pour obtenir user_id et sujet
    const [[msg]] = await pool.query(
      'SELECT user_id, sujet, nom, email FROM contact_messages WHERE id = ?',
      [req.params.id]
    );

    await pool.query(
      'UPDATE contact_messages SET reponse = ?, repondu_at = NOW(), lu = 1 WHERE id = ?',
      [reponse.trim(), req.params.id]
    );

    // Notifier l'utilisateur s'il est inscrit
    if (msg?.user_id) {
      const [[userRow]] = await pool.query('SELECT role FROM users WHERE id = ?', [msg.user_id]);
      const role = userRow?.role || 'client';
      const lien = role === 'notaire' ? '/notaire/messages'
                 : role === 'marketing' ? '/marketing/messages'
                 : '/messages';
      await createNotification(
        msg.user_id,
        'Réponse à votre message',
        `L'équipe Péniel Immobilier a répondu à votre message : "${msg.sujet}". Consultez votre espace messages.`,
        'succes',
        lien
      );
    }

    // Email à l'expéditeur du message
    emailService.sendMessageReponse({ to: msg.email, prenom: msg.nom, sujet: msg.sujet }).catch(() => {});
    res.json({ message: 'Réponse enregistrée.' });
  } catch (err) {
    console.error('sendReply:', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* DELETE /api/contact/:id — admin */
const deleteMessage = async (req, res) => {
  try {
    await pool.query('DELETE FROM contact_messages WHERE id = ?', [req.params.id]);
    res.json({ message: 'Message supprimé.' });
  } catch (err) {
    console.error('deleteMessage:', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* DELETE /api/contact/mes-messages/:id — utilisateur (seulement si pas encore répondu) */
const deleteUserMessage = async (req, res) => {
  try {
    const [[msg]] = await pool.query(
      'SELECT id, user_id, reponse FROM contact_messages WHERE id = ? AND user_id = ?',
      [req.params.id, req.user.id]
    );
    if (!msg) {
      return res.status(404).json({ message: 'Message introuvable.' });
    }
    if (msg.reponse) {
      return res.status(403).json({ message: 'Impossible de supprimer un message auquel l\'administrateur a déjà répondu.' });
    }
    await pool.query('DELETE FROM contact_messages WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
    res.json({ message: 'Message supprimé.' });
  } catch (err) {
    console.error('deleteUserMessage:', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

module.exports = { createMessage, getMessages, getUserMessages, markAsRead, sendReply, deleteMessage, deleteUserMessage };
