const pool = require('../config/db');

/* Logements assignés au constructeur + avancement */
const getLogements = async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT l.*,
             COUNT(DISTINCT c.id)       AS nb_commandes,
             SUM(c.statut = 'valide')   AS nb_valides,
             SUM(c.statut = 'livre')    AS nb_livres
      FROM logements l
      LEFT JOIN commandes c ON c.logement_id = l.id
      GROUP BY l.id
      ORDER BY l.created_at DESC
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* Détail logement + liste commandes actives */
const getLogement = async (req, res) => {
  try {
    const [[logement]] = await pool.query('SELECT * FROM logements WHERE id = ?', [req.params.id]);
    if (!logement) return res.status(404).json({ message: 'Logement introuvable.' });

    const [commandes] = await pool.query(`
      SELECT c.id, c.numero_commande, c.statut, c.created_at,
             u.nom AS user_nom, u.prenom AS user_prenom, u.email AS user_email, u.telephone
      FROM commandes c
      JOIN users u ON c.user_id = u.id
      WHERE c.logement_id = ? AND c.statut NOT IN ('rejete')
      ORDER BY c.created_at DESC
    `, [req.params.id]);

    res.json({ logement, commandes });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* Mettre à jour le statut de disponibilité d'un logement */
const updateStatut = async (req, res) => {
  try {
    const { statut, disponibilite_mois } = req.body;
    const allowed = ['disponible', 'reserve', 'vendu', 'indisponible'];
    if (!allowed.includes(statut)) return res.status(400).json({ message: 'Statut invalide.' });

    await pool.query(
      'UPDATE logements SET statut = ?, disponibilite_mois = ? WHERE id = ?',
      [statut, disponibilite_mois ?? null, req.params.id]
    );
    res.json({ message: 'Statut mis à jour.' });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* Stats globales pour le tableau de bord */
const getStats = async (req, res) => {
  try {
    const [[{ total_logements }]] = await pool.query('SELECT COUNT(*) AS total_logements FROM logements');
    const [[{ disponibles }]]     = await pool.query('SELECT COUNT(*) AS disponibles FROM logements WHERE statut = "disponible"');
    const [[{ reserves }]]        = await pool.query('SELECT COUNT(*) AS reserves FROM logements WHERE statut = "reserve"');
    const [[{ livres }]]          = await pool.query('SELECT COUNT(*) AS livres FROM commandes WHERE statut = "livre"');
    const [[{ en_cours }]]        = await pool.query('SELECT COUNT(*) AS en_cours FROM commandes WHERE statut IN ("paiement_recu","en_validation","valide")');
    const [[{ total_commandes }]] = await pool.query('SELECT COUNT(*) AS total_commandes FROM commandes WHERE statut NOT IN ("rejete")');

    res.json({ total_logements, disponibles, reserves, livres, en_cours, total_commandes });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

module.exports = { getLogements, getLogement, updateStatut, getStats };
