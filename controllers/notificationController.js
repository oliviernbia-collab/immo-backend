const pool = require('../config/db');

const ensureTable = async () => {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS notifications (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      titre VARCHAR(200) NOT NULL,
      message TEXT NOT NULL,
      type ENUM('info','succes','alerte','erreur') DEFAULT 'info',
      lu BOOLEAN DEFAULT FALSE,
      lien VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
};

const getMine = async (req, res) => {
  try {
    await ensureTable();
    const { type, lu, date_from, date_to, page = 1, limit = 20 } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);

    let where = 'user_id = ?';
    const params = [req.user.id];

    if (type) { where += ' AND type = ?'; params.push(type); }
    if (lu !== undefined && lu !== '') { where += ' AND lu = ?'; params.push(lu === 'true' || lu === '1' ? 1 : 0); }
    if (date_from) { where += ' AND created_at >= ?'; params.push(date_from); }
    if (date_to)   { where += ' AND created_at <= ?'; params.push(date_to + ' 23:59:59'); }

    const [rows] = await pool.query(
      `SELECT * FROM notifications WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [...params, parseInt(limit), offset]
    );
    const [[{ total }]] = await pool.query(
      `SELECT COUNT(*) AS total FROM notifications WHERE ${where}`,
      params
    );
    const [[{ unread }]] = await pool.query(
      'SELECT COUNT(*) AS unread FROM notifications WHERE user_id = ? AND lu = FALSE',
      [req.user.id]
    );
    res.json({ notifications: rows, total, unread, page: parseInt(page), limit: parseInt(limit) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const markRead = async (req, res) => {
  try {
    await pool.query('UPDATE notifications SET lu = TRUE WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
    res.json({ message: 'Notification marquée comme lue.' });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const markAllRead = async (req, res) => {
  try {
    await pool.query('UPDATE notifications SET lu = TRUE WHERE user_id = ?', [req.user.id]);
    res.json({ message: 'Toutes les notifications marquées comme lues.' });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

// Utilitaire pour créer une notification depuis d'autres controllers
const createNotification = async (userId, titre, message, type = 'info', lien = null) => {
  try {
    await ensureTable();
    await pool.query(
      'INSERT INTO notifications (user_id, titre, message, type, lien) VALUES (?,?,?,?,?)',
      [userId, titre, message, type, lien]
    );
  } catch (err) {
    console.error('Notification error:', err.message);
  }
};

module.exports = { getMine, markRead, markAllRead, createNotification };
