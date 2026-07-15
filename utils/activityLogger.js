const pool = require('../config/db');

async function logActivity({ userId, userName, userRole, action, type = 'autre', entityId = null, details = null, ip = null }) {
  try {
    await pool.query(
      `INSERT INTO journal_activites (user_id, user_nom, user_role, action, type, entity_id, details, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId || null, userName || null, userRole || null, action, type, entityId || null, details || null, ip || null]
    );
  } catch (_) {
    // Silent — ne pas bloquer la requête principale
  }
}

module.exports = { logActivity };
