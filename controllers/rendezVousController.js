const pool = require('../config/db');

async function ensureTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rendez_vous (
      id INT AUTO_INCREMENT PRIMARY KEY,
      commande_id INT NOT NULL,
      user_id INT NOT NULL,
      notaire_id INT,
      date_rdv DATETIME NOT NULL,
      lieu VARCHAR(255),
      statut ENUM('planifie','confirme','effectue','annule') DEFAULT 'planifie',
      notes TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      FOREIGN KEY (commande_id) REFERENCES commandes(id),
      FOREIGN KEY (user_id)     REFERENCES users(id)
    )
  `);
  for (const sql of [
    "ALTER TABLE rendez_vous ADD COLUMN IF NOT EXISTS lieu VARCHAR(255)",
    "ALTER TABLE rendez_vous ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP",
  ]) {
    try { await pool.query(sql); } catch (_) {}
  }
}
ensureTable();

/* GET /api/rdv — notaire voit tous ses RDV / admin tous */
const getAll = async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT r.*,
             c.numero_commande, l.nom AS logement_nom,
             u.nom AS user_nom, u.prenom AS user_prenom, u.email AS user_email, u.telephone AS user_telephone
      FROM rendez_vous r
      JOIN commandes c ON r.commande_id = c.id
      JOIN logements l ON c.logement_id = l.id
      JOIN users u ON r.user_id = u.id
      ORDER BY r.date_rdv DESC
    `);
    res.json(rows);
  } catch (err) {
    console.error('getAll rdv:', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* GET /api/rdv/mes-rdv — client voit ses RDV */
const getMine = async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT r.*,
             c.numero_commande, l.nom AS logement_nom
      FROM rendez_vous r
      JOIN commandes c ON r.commande_id = c.id
      JOIN logements l ON c.logement_id = l.id
      WHERE r.user_id = ?
      ORDER BY r.date_rdv DESC
    `, [req.user.id]);
    res.json(rows);
  } catch (err) {
    console.error('getMine rdv:', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* POST /api/rdv — notaire crée un RDV */
const create = async (req, res) => {
  try {
    const { commande_id, date_rdv, lieu, notes } = req.body;
    if (!commande_id || !date_rdv) {
      return res.status(400).json({ message: 'commande_id et date_rdv sont obligatoires.' });
    }

    const [[commande]] = await pool.query(
      'SELECT user_id FROM commandes WHERE id = ?', [commande_id]
    );
    if (!commande) return res.status(404).json({ message: 'Commande introuvable.' });

    const [result] = await pool.query(
      `INSERT INTO rendez_vous (commande_id, user_id, notaire_id, date_rdv, lieu, notes)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [commande_id, commande.user_id, req.user.id, date_rdv, lieu || null, notes || null]
    );

    // Notifier le client
    const { createNotification } = require('./notificationController');
    await createNotification(
      commande.user_id,
      'Rendez-vous notaire planifié',
      `Un rendez-vous est fixé le ${new Date(date_rdv).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}${lieu ? ' — ' + lieu : ''}.`,
      'succes',
      '/echeancier'
    );

    res.status(201).json({ message: 'Rendez-vous créé.', id: result.insertId });
  } catch (err) {
    console.error('create rdv:', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* PUT /api/rdv/:id — notaire modifie un RDV */
const update = async (req, res) => {
  try {
    const { date_rdv, lieu, statut, notes } = req.body;
    const [[rdv]] = await pool.query('SELECT * FROM rendez_vous WHERE id = ?', [req.params.id]);
    if (!rdv) return res.status(404).json({ message: 'RDV introuvable.' });

    await pool.query(
      `UPDATE rendez_vous SET date_rdv = ?, lieu = ?, statut = ?, notes = ? WHERE id = ?`,
      [date_rdv || rdv.date_rdv, lieu ?? rdv.lieu, statut || rdv.statut, notes ?? rdv.notes, req.params.id]
    );

    // Notifier le client si changement de statut
    if (statut && statut !== rdv.statut) {
      const { createNotification } = require('./notificationController');
      const msgs = {
        confirme: 'Votre rendez-vous notaire a été confirmé.',
        effectue: 'Votre rendez-vous notaire a eu lieu. Le dossier est en cours de traitement.',
        annule:   'Votre rendez-vous notaire a été annulé. Un nouveau RDV sera planifié.',
      };
      if (msgs[statut]) {
        await createNotification(rdv.user_id, 'Mise à jour rendez-vous', msgs[statut], statut === 'annule' ? 'alerte' : 'succes', '/echeancier');
      }
    }

    res.json({ message: 'Rendez-vous mis à jour.' });
  } catch (err) {
    console.error('update rdv:', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* DELETE /api/rdv/:id — notaire supprime */
const remove = async (req, res) => {
  try {
    await pool.query('DELETE FROM rendez_vous WHERE id = ?', [req.params.id]);
    res.json({ message: 'Rendez-vous supprimé.' });
  } catch (err) {
    console.error('remove rdv:', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

module.exports = { getAll, getMine, create, update, remove };
