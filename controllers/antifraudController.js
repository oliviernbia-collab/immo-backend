const pool = require('../config/db');
const antifraud = require('../services/antifraudService');

/* GET /api/admin/fraud/alerts — liste alertes */
const getAlerts = async (req, res) => {
  try {
    const { statut, severity, page = 1, limit = 30 } = req.query;
    const offset = (page - 1) * limit;
    let q = `SELECT fa.*, u.prenom, u.nom, u.email
             FROM fraud_alerts fa
             LEFT JOIN users u ON fa.user_id = u.id
             WHERE 1=1`;
    const params = [];
    if (statut)   { q += ' AND fa.statut = ?';   params.push(statut); }
    if (severity) { q += ' AND fa.severity = ?'; params.push(severity); }
    q += ' ORDER BY fa.created_at DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), parseInt(offset));

    const [rows] = await pool.query(q, params);
    const [total] = await pool.query(
      `SELECT COUNT(*) AS n FROM fraud_alerts WHERE 1=1
       ${statut ? ' AND statut = ?' : ''} ${severity ? ' AND severity = ?' : ''}`,
      [...(statut ? [statut] : []), ...(severity ? [severity] : [])]
    );
    res.json({ data: rows, total: total[0].n });
  } catch (err) {
    console.error('getAlerts:', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* GET /api/admin/fraud/stats */
const getStats = async (req, res) => {
  try {
    const [[counts]] = await pool.query(`
      SELECT
        COUNT(*) AS total,
        SUM(statut = 'ouvert') AS ouverts,
        SUM(severity IN ('eleve','critique')) AS graves,
        SUM(statut = 'confirme') AS confirmes,
        SUM(DATE(created_at) = CURDATE()) AS aujourd_hui
      FROM fraud_alerts
    `);
    const [parType] = await pool.query(`
      SELECT type, COUNT(*) AS nb FROM fraud_alerts
      GROUP BY type ORDER BY nb DESC
    `);
    const [parSeverite] = await pool.query(`
      SELECT severity, COUNT(*) AS nb FROM fraud_alerts GROUP BY severity
    `);
    const [ipsRisquees] = await pool.query(`
      SELECT ip_address, COUNT(*) AS nb_alertes, MAX(created_at) AS derniere
      FROM fraud_alerts WHERE ip_address IS NOT NULL
      GROUP BY ip_address ORDER BY nb_alertes DESC LIMIT 10
    `);
    res.json({ counts, parType, parSeverite, ipsRisquees });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* PUT /api/admin/fraud/alerts/:id — traiter une alerte */
const traitAlert = async (req, res) => {
  try {
    const { statut, action } = req.body;
    await pool.query(
      'UPDATE fraud_alerts SET statut = ?, traite_par = ?, traite_at = NOW() WHERE id = ?',
      [statut, req.user.id, req.params.id]
    );
    // Si alerte confirmée + action blacklist
    if (statut === 'confirme' && action === 'blacklist_ip') {
      const [[alert]] = await pool.query('SELECT ip_address FROM fraud_alerts WHERE id = ?', [req.params.id]);
      if (alert?.ip_address) await antifraud.blacklistIp(alert.ip_address, 'Alerte fraude confirmée', 48);
    }
    res.json({ message: 'Alerte mise à jour.' });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* GET /api/admin/fraud/scores — scores utilisateurs */
const getScores = async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT us.*, u.prenom, u.nom, u.email, u.telephone,
             (SELECT COUNT(*) FROM fraud_alerts fa WHERE fa.user_id = us.user_id AND fa.statut = 'ouvert') AS alertes_actives
      FROM user_scores us
      JOIN users u ON us.user_id = u.id
      ORDER BY us.score_confiance ASC
      LIMIT 100
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* GET /api/admin/fraud/blacklist */
const getBlacklist = async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM ip_blacklist ORDER BY created_at DESC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* DELETE /api/admin/fraud/blacklist/:ip */
const removeFromBlacklist = async (req, res) => {
  try {
    await pool.query('DELETE FROM ip_blacklist WHERE ip_address = ?', [req.params.ip]);
    res.json({ message: 'IP retirée de la liste noire.' });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

module.exports = { getAlerts, getStats, traitAlert, getScores, getBlacklist, removeFromBlacklist };
