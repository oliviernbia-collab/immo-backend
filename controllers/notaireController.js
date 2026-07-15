const pool = require('../config/db');
const { createNotification } = require('./notificationController');
const { logActivity } = require('../utils/activityLogger');

const getDossiers = async (req, res) => {
  try {
    const { statut = 'en_validation' } = req.query;
    const statutList = statut === 'tous'
      ? ['en_attente', 'paiement_recu', 'en_validation', 'valide', 'rejete', 'livre']
      : [statut];

    const placeholders = statutList.map(() => '?').join(',');
    const [rows] = await pool.query(
      `SELECT c.*, l.nom AS logement_nom, l.code_produit, l.type, l.superficie,
              l.cle_validation, l.mensualite, l.localite, l.province, l.adresse,
              u.nom AS user_nom, u.prenom AS user_prenom, u.email AS user_email,
              u.telephone AS user_telephone
       FROM commandes c
       JOIN logements l ON c.logement_id = l.id
       JOIN users u ON c.user_id = u.id
       WHERE c.statut IN (${placeholders})
       ORDER BY c.created_at DESC`,
      statutList
    );

    for (const row of rows) {
      const [paiements] = await pool.query(
        'SELECT * FROM paiements WHERE commande_id = ? AND statut = "confirme"',
        [row.id]
      );
      row.paiements = paiements;
    }

    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const getStats = async (req, res) => {
  try {
    const [[{ en_validation }]] = await pool.query('SELECT COUNT(*) AS en_validation FROM commandes WHERE statut = "en_validation"');
    const [[{ valides }]] = await pool.query('SELECT COUNT(*) AS valides FROM commandes WHERE statut = "valide"');
    const [[{ livres }]] = await pool.query('SELECT COUNT(*) AS livres FROM commandes WHERE statut = "livre"');
    const [[{ rejetes }]] = await pool.query('SELECT COUNT(*) AS rejetes FROM commandes WHERE statut = "rejete"');
    const [[{ total }]] = await pool.query('SELECT COUNT(*) AS total FROM commandes');
    res.json({ en_validation, valides, livres, rejetes, total });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const validerDossier = async (req, res) => {
  try {
    const { statut, notes } = req.body;
    const allowed = ['en_validation', 'valide', 'rejete', 'livre'];
    if (!allowed.includes(statut)) {
      return res.status(400).json({ message: 'Statut invalide.' });
    }

    const [rows] = await pool.query(
      `SELECT c.*, u.nom AS user_nom, u.prenom AS user_prenom
       FROM commandes c JOIN users u ON c.user_id = u.id WHERE c.id = ?`,
      [req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ message: 'Dossier introuvable.' });

    await pool.query('UPDATE commandes SET statut = ?, notes = ? WHERE id = ?', [statut, notes || null, req.params.id]);

    const msgs = {
      en_validation: { titre: 'Dossier en cours d\'examen', msg: 'Votre dossier a été remis en validation. Le notaire l\'examinera prochainement.', type: 'info' },
      valide: { titre: 'Dossier validé', msg: 'Votre dossier a été validé juridiquement. Votre contrat est en cours de préparation.', type: 'succes' },
      rejete: { titre: 'Dossier rejeté',  msg: `Votre dossier a été rejeté. ${notes || 'Contactez notre équipe.'}`, type: 'erreur' },
      livre:  { titre: 'Livraison confirmée', msg: 'Félicitations ! Votre logement vous a été livré.', type: 'succes' },
    };

    const n = msgs[statut];
    await createNotification(rows[0].user_id, n.titre, n.msg, n.type, '/commandes');

    logActivity({ userId: req.user.id, userName: `${req.user.prenom || ''} ${req.user.nom || ''}`.trim() || req.user.email, userRole: req.user.role, action: `Dossier #${req.params.id} de ${rows[0].user_prenom} ${rows[0].user_nom} → "${statut}"`, type: 'notaire', entityId: req.params.id, ip: req.ip });
    res.json({ message: 'Dossier mis à jour avec succès.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: err.message || 'Erreur serveur.' });
  }
};

module.exports = { getDossiers, getStats, validerDossier };
