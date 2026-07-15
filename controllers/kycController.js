/**
 * KYC — Know Your Customer
 * Niveaux : aucun → basique → avance → complet
 */
const pool = require('../config/db');
const path = require('path');
const fs = require('fs');

const ALL_DOC_TYPES = [
  'piece_identite','passeport','permis_conduire','extrait_naissance',
  'justificatif_domicile','photo_selfie','contrat_mariage',
  'attestation_revenu','procuration'
];

async function ensureTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS kyc_documents (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      type VARCHAR(50) NOT NULL,
      fichier VARCHAR(255) NOT NULL,
      statut ENUM('soumis','valide','rejete') DEFAULT 'soumis',
      notes TEXT,
      valide_par INT,
      valide_at TIMESTAMP NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      UNIQUE KEY unique_user_type (user_id, type)
    )
  `);
  // Migration : passer le type de ENUM à VARCHAR si besoin
  try {
    await pool.query(`
      ALTER TABLE kyc_documents MODIFY COLUMN type VARCHAR(50) NOT NULL
    `);
  } catch (_) {}
}
ensureTable();

/* Calculer le niveau KYC d'un user */
async function computeKycLevel(userId) {
  const [[score]] = await pool.query('SELECT * FROM user_scores WHERE user_id = ?', [userId]);
  const [docs] = await pool.query(
    "SELECT type FROM kyc_documents WHERE user_id = ? AND statut = 'valide'", [userId]
  );
  const validDocs = docs.map(d => d.type);
  const hasPiece = validDocs.includes('piece_identite') || validDocs.includes('passeport');
  const hasSelfie = validDocs.includes('photo_selfie');
  const hasDomicile = validDocs.includes('justificatif_domicile');
  const hasPhone = score?.verified_phone;

  let level = 'aucun';
  if (hasPhone) level = 'basique';
  if (hasPhone && hasPiece) level = 'avance';
  if (hasPhone && hasPiece && hasSelfie && hasDomicile) level = 'complet';

  // Mettre à jour le score
  await pool.query(
    `INSERT INTO user_scores (user_id, niveau_kyc, verified_kyc)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE niveau_kyc = ?, verified_kyc = ?`,
    [userId, level, level !== 'aucun', level, level !== 'aucun']
  );

  // Bonus score si KYC avancé
  if (level === 'avance' || level === 'complet') {
    await pool.query(
      'UPDATE user_scores SET score_confiance = LEAST(100, score_confiance + 10) WHERE user_id = ? AND score_confiance < 90',
      [userId]
    );
  }

  return level;
}

/* POST /api/kyc/upload — soumettre un document */
const upload = async (req, res) => {
  try {
    const { type } = req.body;
    const userId = req.user.id;
    const validTypes = ALL_DOC_TYPES;

    if (!validTypes.includes(type)) return res.status(400).json({ message: 'Type de document invalide.' });
    if (!req.file) return res.status(400).json({ message: 'Aucun fichier fourni.' });

    await pool.query(
      `INSERT INTO kyc_documents (user_id, type, fichier)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE fichier = ?, statut = 'soumis', notes = NULL`,
      [userId, type, req.file.filename, req.file.filename]
    );

    res.status(201).json({ message: 'Document soumis pour vérification.', fichier: req.file.filename });
  } catch (err) {
    console.error('kyc upload:', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* GET /api/kyc/mon-kyc — statut KYC du client */
const getMyKyc = async (req, res) => {
  try {
    const userId = req.user.id;
    const [docs] = await pool.query('SELECT * FROM kyc_documents WHERE user_id = ?', [userId]);
    const [[score]] = await pool.query('SELECT * FROM user_scores WHERE user_id = ?', [userId]);
    const level = await computeKycLevel(userId);
    res.json({ level, verified_phone: score?.verified_phone || false, documents: docs, score_confiance: score?.score_confiance || 50 });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* GET /api/kyc/admin — admin voit les docs en attente */
const getAdmin = async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT kd.*, u.prenom, u.nom, u.email
      FROM kyc_documents kd JOIN users u ON kd.user_id = u.id
      WHERE kd.statut = 'soumis'
      ORDER BY kd.created_at ASC
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* GET /api/kyc/admin/dossiers — admin voit TOUS les dossiers clients avec filtres */
const getAdminDossiers = async (req, res) => {
  try {
    const { statut, search, date_from, date_to, page = 1, limit = 20 } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);

    let where = '1=1';
    const params = [];

    if (statut && statut !== 'tous') {
      where += ' AND kd.statut = ?';
      params.push(statut);
    }
    if (search) {
      where += ' AND (u.nom LIKE ? OR u.prenom LIKE ? OR u.email LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (date_from) {
      where += ' AND kd.created_at >= ?';
      params.push(date_from);
    }
    if (date_to) {
      where += ' AND kd.created_at <= ?';
      params.push(date_to + ' 23:59:59');
    }

    const [rows] = await pool.query(
      `SELECT kd.*, u.prenom, u.nom, u.email, u.telephone,
              av.prenom AS valide_prenom, av.nom AS valide_nom
       FROM kyc_documents kd
       JOIN users u ON kd.user_id = u.id
       LEFT JOIN users av ON kd.valide_par = av.id
       WHERE ${where}
       ORDER BY kd.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, parseInt(limit), offset]
    );

    const [[{ total }]] = await pool.query(
      `SELECT COUNT(*) AS total FROM kyc_documents kd JOIN users u ON kd.user_id = u.id WHERE ${where}`,
      params
    );

    res.json({ data: rows, total, page: parseInt(page), limit: parseInt(limit) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* DELETE /api/kyc/mon-kyc/:id — client supprime son document en attente */
const deleteMyDocument = async (req, res) => {
  try {
    const [[doc]] = await pool.query(
      'SELECT * FROM kyc_documents WHERE id = ? AND user_id = ?',
      [req.params.id, req.user.id]
    );
    if (!doc) return res.status(404).json({ message: 'Document introuvable.' });
    if (doc.statut !== 'soumis') {
      return res.status(400).json({ message: 'Seuls les documents en attente peuvent être supprimés.' });
    }

    // Supprimer le fichier physique
    const filePath = path.join(__dirname, '../uploads', doc.fichier);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);

    await pool.query('DELETE FROM kyc_documents WHERE id = ?', [doc.id]);
    res.json({ message: 'Document supprimé.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* PUT /api/admin/kyc/:id — admin valide/rejette */
const validate = async (req, res) => {
  try {
    const { statut, notes } = req.body;
    if (!['valide','rejete'].includes(statut)) return res.status(400).json({ message: 'Statut invalide.' });
    const [[doc]] = await pool.query('SELECT user_id FROM kyc_documents WHERE id = ?', [req.params.id]);
    if (!doc) return res.status(404).json({ message: 'Document introuvable.' });

    await pool.query(
      'UPDATE kyc_documents SET statut = ?, notes = ?, valide_par = ?, valide_at = NOW() WHERE id = ?',
      [statut, notes || null, req.user.id, req.params.id]
    );

    const level = await computeKycLevel(doc.user_id);
    res.json({ message: `Document ${statut}. Niveau KYC : ${level}` });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

module.exports = { upload, getMyKyc, getAdmin, getAdminDossiers, validate, deleteMyDocument, computeKycLevel };
