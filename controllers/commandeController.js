const pool = require('../config/db');
const { v4: uuidv4 } = require('uuid');
const { logActivity } = require('../utils/activityLogger');
const email = require('../utils/emailService');
const { generatePDF } = require('../utils/pdfGenerator');

const create = async (req, res) => {
  try {
    const { logement_id } = req.body;
    const user_id = req.user.id;

    const [logement] = await pool.query('SELECT * FROM logements WHERE id = ?', [logement_id]);
    if (logement.length === 0) return res.status(404).json({ message: 'Logement non trouvé.' });

    // Block if already occupied (another client has an active commande)
    if (logement[0].statut !== 'disponible') {
      return res.status(409).json({ message: 'Ce bien est déjà occupé. Il ne peut être réservé qu\'une fois libéré par l\'administrateur.' });
    }

    const [existing] = await pool.query(
      'SELECT id FROM commandes WHERE user_id = ? AND logement_id = ? AND statut NOT IN ("rejete")',
      [user_id, logement_id]
    );
    if (existing.length > 0) return res.status(409).json({ message: 'Vous avez déjà une commande pour ce logement.' });

    const num = `PEN-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const id = uuidv4();

    await pool.query(
      `INSERT INTO commandes (uuid, user_id, logement_id, numero_commande, montant_total)
       VALUES (?, ?, ?, ?, ?)`,
      [id, user_id, logement_id, num, logement[0].prix_total]
    );

    // Mark logement as occupied (reserve for souscription, vendu for vente)
    const newStatut = logement[0].categorie === 'vente' ? 'vendu' : 'reserve';
    await pool.query('UPDATE logements SET statut = ? WHERE id = ?', [newStatut, logement_id]);

    logActivity({ userId: user_id, userName: `${req.user.prenom || ''} ${req.user.nom || ''}`.trim() || req.user.email, userRole: req.user.role, action: `Nouvelle commande ${num} — ${logement[0].nom}`, type: 'commande', ip: req.ip });
    res.status(201).json({ message: 'Commande créée avec succès.', numero_commande: num });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const getMine = async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT c.*, l.nom AS logement_nom, l.code_produit, l.type, l.superficie,
              l.cle_validation, l.mensualite, l.localite, l.province, l.categorie AS logement_categorie
       FROM commandes c
       JOIN logements l ON c.logement_id = l.id
       WHERE c.user_id = ?
       ORDER BY c.created_at DESC`,
      [req.user.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const getOne = async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT c.*, l.nom AS logement_nom, l.code_produit, l.type, l.superficie,
              l.cle_validation, l.mensualite, l.loyer_mensuel, l.localite, l.province, l.adresse,
              l.categorie AS logement_categorie,
              u.nom AS user_nom, u.prenom AS user_prenom, u.email AS user_email, u.telephone AS user_telephone
       FROM commandes c
       JOIN logements l ON c.logement_id = l.id
       JOIN users u ON c.user_id = u.id
       WHERE c.uuid = ? OR c.id = ?`,
      [req.params.id, req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ message: 'Commande non trouvée.' });

    const commande = rows[0];
    if (req.user.role !== 'admin' && commande.user_id !== req.user.id) {
      return res.status(403).json({ message: 'Accès non autorisé.' });
    }

    const [paiements] = await pool.query('SELECT * FROM paiements WHERE commande_id = ? ORDER BY created_at DESC', [commande.id]);
    commande.paiements = paiements;

    res.json(commande);
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const getAll = async (req, res) => {
  try {
    const { statut, search, date_from, date_to, page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;
    let where = 'WHERE 1=1';
    const params = [];

    if (statut)    { where += ' AND c.statut = ?';                                   params.push(statut); }
    if (search)    { const s = `%${search}%`; where += ' AND (u.nom LIKE ? OR u.prenom LIKE ? OR u.email LIKE ? OR CONCAT(u.prenom, " ", u.nom) LIKE ? OR c.numero_commande LIKE ?)'; params.push(s, s, s, s, s); }
    if (date_from) { where += ' AND c.created_at >= ?';                              params.push(date_from); }
    if (date_to)   { where += ' AND c.created_at <= ?';                              params.push(date_to + ' 23:59:59'); }

    const base = `FROM commandes c JOIN logements l ON c.logement_id = l.id JOIN users u ON c.user_id = u.id ${where}`;

    const [rows] = await pool.query(
      `SELECT c.*, l.nom AS logement_nom, l.code_produit, u.nom AS user_nom, u.prenom AS user_prenom, u.email AS user_email ${base} ORDER BY c.created_at DESC LIMIT ? OFFSET ?`,
      [...params, parseInt(limit), parseInt(offset)]
    );
    const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${base}`, params);
    res.json({ data: rows, total, page: parseInt(page), limit: parseInt(limit) });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const updateStatut = async (req, res) => {
  try {
    const { statut, notes } = req.body;
    const [[cmd]] = await pool.query(
      `SELECT c.numero_commande, c.user_id, c.logement_id, u.prenom, u.email
       FROM commandes c JOIN users u ON c.user_id = u.id WHERE c.id = ?`,
      [req.params.id]
    );
    await pool.query('UPDATE commandes SET statut = ?, notes = ? WHERE id = ?', [statut, notes, req.params.id]);

    if (cmd) {
      // When rejected → free the logement if no other active commande
      if (statut === 'rejete') {
        const [others] = await pool.query(
          'SELECT id FROM commandes WHERE logement_id = ? AND statut NOT IN ("rejete") AND id != ?',
          [cmd.logement_id, req.params.id]
        );
        if (others.length === 0) {
          await pool.query('UPDATE logements SET statut = "disponible" WHERE id = ?', [cmd.logement_id]);
        }
      }
      // When delivered → mark as sold
      if (statut === 'livre') {
        await pool.query('UPDATE logements SET statut = "vendu" WHERE id = ?', [cmd.logement_id]);
      }
    }

    logActivity({ userId: req.user.id, userName: `${req.user.prenom || ''} ${req.user.nom || ''}`.trim() || req.user.email, userRole: req.user.role, action: `Commande #${req.params.id} → statut "${statut}"`, type: 'commande', entityId: req.params.id, ip: req.ip });
    if (cmd) {
      await email.sendStatutCommande({ to: cmd.email, prenom: cmd.prenom, numero: cmd.numero_commande, statut });
    }
    res.json({ message: 'Statut mis à jour.' });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const getDocument = async (req, res) => {
  try {
    const { id, type } = req.params;
    const validTypes = ['bon_commande', 'facture_proforma', 'contrat', 'quittance'];
    if (!validTypes.includes(type)) return res.status(400).json({ message: 'Type de document invalide.' });

    const [rows] = await pool.query(
      `SELECT c.*, l.nom AS logement_nom, l.code_produit, l.type AS logement_type,
              l.superficie, l.nb_chambres, l.nb_salles_eau,
              l.cle_validation, l.mensualite, l.loyer_mensuel, l.duree_paiement,
              l.localite, l.province, l.adresse AS logement_adresse,
              u.nom AS user_nom, u.prenom AS user_prenom, u.email AS user_email,
              u.telephone AS user_telephone, u.nationalite, u.adresse AS user_adresse
       FROM commandes c
       JOIN logements l ON c.logement_id = l.id
       JOIN users u ON c.user_id = u.id
       WHERE c.id = ?`,
      [id]
    );
    if (rows.length === 0) return res.status(404).json({ message: 'Commande introuvable.' });

    const c = rows[0];
    if (req.user.role === 'client' && c.user_id !== req.user.id) {
      return res.status(403).json({ message: 'Accès non autorisé.' });
    }

    const restrictedTypes = ['contrat', 'quittance'];
    const allowedStatuts  = ['valide', 'livre'];
    if (restrictedTypes.includes(type) && !allowedStatuts.includes(c.statut)) {
      return res.status(403).json({ message: 'Ce document sera disponible après validation juridique.' });
    }

    const [paiements] = await pool.query(
      'SELECT * FROM paiements WHERE commande_id = ? AND statut = "confirme" ORDER BY created_at',
      [c.id]
    );

    // Génération PDF si demandé (param ?pdf=1)
    if (req.query.pdf === '1') {
      return generatePDF(res, type, { commande: c, paiements });
    }

    res.json({ commande: c, paiements, type });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* GET /api/commandes/:id/echeancier */
const getEcheancier = async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT c.*, l.mensualite, l.cle_validation, l.duree_paiement, l.nom AS logement_nom
       FROM commandes c JOIN logements l ON c.logement_id = l.id
       WHERE c.id = ?`,
      [req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ message: 'Commande introuvable.' });
    const c = rows[0];
    if (req.user.role !== 'admin' && c.user_id !== req.user.id) {
      return res.status(403).json({ message: 'Accès non autorisé.' });
    }

    // Paiements mensualités confirmés, triés par date
    const [mensualites] = await pool.query(
      `SELECT montant, created_at FROM paiements
       WHERE commande_id = ? AND type_paiement = 'mensualite' AND statut = 'confirme'
       ORDER BY created_at`,
      [c.id]
    );

    // Paiement apport confirmé
    const [apports] = await pool.query(
      `SELECT SUM(montant) AS total FROM paiements
       WHERE commande_id = ? AND type_paiement IN ('apport','adhesion','frais_dossier') AND statut = 'confirme'`,
      [c.id]
    );
    const totalApport = Number(apports[0]?.total || 0);

    const duree      = Number(c.duree_paiement) || 240;
    const mensualite = Number(c.mensualite) || Math.round((Number(c.montant_total) - Number(c.cle_validation)) / duree);
    const debut      = new Date(c.created_at);
    const now        = new Date();

    // Générer l'échéancier
    const lignes = [];
    for (let i = 1; i <= duree; i++) {
      const echeance = new Date(debut);
      echeance.setMonth(echeance.getMonth() + i);
      const paid    = i <= mensualites.length;
      const overdue = !paid && echeance < now;
      lignes.push({
        numero:   i,
        echeance: echeance.toISOString().slice(0, 10),
        montant:  mensualite,
        statut:   paid ? 'paye' : overdue ? 'retard' : 'a_venir',
        paiement_date: paid ? mensualites[i - 1]?.created_at : null,
      });
    }

    res.json({
      commande_id:     c.id,
      logement_nom:    c.logement_nom,
      montant_total:   Number(c.montant_total),
      apport_verse:    totalApport,
      mensualite,
      duree,
      mois_payes:      mensualites.length,
      mois_restants:   duree - mensualites.length,
      montant_restant: Math.max(0, (duree - mensualites.length) * mensualite),
      lignes,
    });
  } catch (err) {
    console.error('getEcheancier:', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const getMesBiens = async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT c.id, c.uuid, c.numero_commande, c.statut, c.montant_total, c.montant_paye,
              c.created_at, c.updated_at, c.notes,
              l.id AS logement_id, l.nom AS logement_nom, l.code_produit, l.type,
              l.superficie, l.nb_chambres, l.nb_salles_eau, l.localite, l.province,
              l.adresse, l.categorie AS logement_categorie, l.images
       FROM commandes c
       JOIN logements l ON c.logement_id = l.id
       WHERE c.user_id = ? AND c.statut = 'livre'
       ORDER BY c.updated_at DESC`,
      [req.user.id]
    );
    // Parse images JSON
    const data = rows.map(r => ({
      ...r,
      images: (() => { try { return JSON.parse(r.images || '[]'); } catch { return []; } })(),
    }));
    res.json(data);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

module.exports = { create, getMine, getMesBiens, getOne, getAll, updateStatut, getDocument, getEcheancier };
