const pool = require('../config/db');
const { v4: uuidv4 } = require('uuid');
const bcrypt = require('bcryptjs');
const { logActivity } = require('../utils/activityLogger');

const getStats = async (req, res) => {
  try {
    const [[{ total_clients }]] = await pool.query('SELECT COUNT(*) AS total_clients FROM users WHERE role = "client"');
    const [[{ total_commandes }]] = await pool.query('SELECT COUNT(*) AS total_commandes FROM commandes');
    const [[{ total_revenus }]] = await pool.query('SELECT COALESCE(SUM(montant),0) AS total_revenus FROM paiements WHERE statut = "confirme"');
    const [[{ commandes_validees }]] = await pool.query('SELECT COUNT(*) AS commandes_validees FROM commandes WHERE statut = "valide"');
    const [[{ commandes_en_attente }]] = await pool.query('SELECT COUNT(*) AS commandes_en_attente FROM commandes WHERE statut IN ("en_attente","paiement_recu","en_validation")');
    const [[{ paiements_en_attente }]] = await pool.query('SELECT COUNT(*) AS paiements_en_attente FROM paiements WHERE statut = "en_attente"');
    const [[{ total_logements }]] = await pool.query('SELECT COUNT(*) AS total_logements FROM logements WHERE statut = "disponible"');

    let messages_non_lus = 0;
    try {
      const [[r]] = await pool.query('SELECT COUNT(*) AS cnt FROM contact_messages WHERE lu = 0');
      messages_non_lus = r.cnt;
    } catch (_) {}

    const [logementsStats] = await pool.query('SELECT statut, COUNT(*) AS count FROM logements GROUP BY statut');
    const [revenusParMois] = await pool.query(
      `SELECT DATE_FORMAT(created_at, '%Y-%m') AS mois, SUM(montant) AS total
       FROM paiements WHERE statut = 'confirme'
       GROUP BY mois ORDER BY mois DESC LIMIT 12`
    );
    const [dernieresCommandes] = await pool.query(
      `SELECT c.id, c.numero_commande, c.statut, c.montant_total, c.montant_paye,
              c.notes, c.created_at, c.date_signature, c.date_livraison_prevue,
              u.prenom AS user_prenom, u.nom AS user_nom,
              u.email AS user_email, u.telephone AS user_telephone,
              l.nom AS logement_nom, l.code_produit, l.type AS logement_type,
              l.superficie, l.localite, l.province, l.categorie
       FROM commandes c
       JOIN users u ON c.user_id = u.id
       JOIN logements l ON c.logement_id = l.id
       ORDER BY c.created_at DESC LIMIT 5`
    );

    // Stats parcelles (type foncier)
    const [[{ total_parcelles }]] = await pool.query('SELECT COUNT(*) AS total_parcelles FROM logements WHERE type = "foncier"');
    const [[{ parcelles_disponibles }]] = await pool.query('SELECT COUNT(*) AS parcelles_disponibles FROM logements WHERE type = "foncier" AND statut = "disponible"');
    const [[{ parcelles_reservees }]] = await pool.query('SELECT COUNT(*) AS parcelles_reservees FROM logements WHERE type = "foncier" AND statut IN ("reserve","vendu")');
    const [[{ superficie_totale }]] = await pool.query('SELECT COALESCE(SUM(superficie),0) AS superficie_totale FROM logements WHERE type = "foncier"');
    const [parcellesStats] = await pool.query('SELECT statut, COUNT(*) AS count FROM logements WHERE type = "foncier" GROUP BY statut');
    const [dernieresParcelles] = await pool.query(
      `SELECT id, code_produit, nom, superficie, prix_total, cle_validation, statut, localite, province, created_at
       FROM logements WHERE type = "foncier" ORDER BY created_at DESC LIMIT 6`
    );

    res.json({
      total_clients, total_commandes, total_revenus, commandes_validees,
      commandes_en_attente, paiements_en_attente, total_logements, messages_non_lus,
      logements_stats: logementsStats, revenus_par_mois: revenusParMois,
      dernieres_commandes: dernieresCommandes,
      total_parcelles, parcelles_disponibles, parcelles_reservees, superficie_totale,
      parcelles_stats: parcellesStats, dernieres_parcelles: dernieresParcelles,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const getUsers = async (req, res) => {
  try {
    const { role, statut, search, page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;
    let query = 'SELECT id, uuid, nom, prenom, email, telephone, role, statut, created_at FROM users WHERE 1=1';
    const params = [];
    if (role) { query += ' AND role = ?'; params.push(role); }
    if (statut) { query += ' AND statut = ?'; params.push(statut); }
    if (search) { query += ' AND (nom LIKE ? OR prenom LIKE ? OR email LIKE ?)'; params.push(`%${search}%`, `%${search}%`, `%${search}%`); }
    query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), parseInt(offset));
    const [rows] = await pool.query(query, params);
    const [[{ total }]] = await pool.query('SELECT COUNT(*) AS total FROM users');
    res.json({ data: rows, total });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const updateUser = async (req, res) => {
  try {
    const { role, statut } = req.body;
    await pool.query('UPDATE users SET role = ?, statut = ? WHERE id = ?', [role, statut, req.params.id]);
    res.json({ message: 'Utilisateur mis à jour.' });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const deleteUser = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const targetId = parseInt(req.params.id);
    if (targetId === req.user.id) {
      conn.release();
      return res.status(400).json({ message: 'Vous ne pouvez pas supprimer votre propre compte.' });
    }

    const [[target]] = await conn.query('SELECT id, prenom, nom, role FROM users WHERE id = ?', [targetId]);
    if (!target) {
      conn.release();
      return res.status(404).json({ message: 'Utilisateur introuvable.' });
    }

    const [[{ total: nbCommandes }]] = await conn.query('SELECT COUNT(*) AS total FROM commandes WHERE user_id = ?', [targetId]);
    if (nbCommandes > 0) {
      conn.release();
      return res.status(400).json({ message: `Impossible de supprimer : cet utilisateur possède ${nbCommandes} commande(s).` });
    }

    await conn.beginTransaction();

    // Supprimer les enregistrements dépendants dans l'ordre des contraintes FK
    const tables = [
      'user_scores',
      'notifications',
      'rendez_vous',
      'kyc_documents',
      'documents',
      'mobile_paiements',
      'paiements',
    ];
    for (const table of tables) {
      try {
        await conn.query(`DELETE FROM ${table} WHERE user_id = ?`, [targetId]);
      } catch (_) { /* table may not exist */ }
    }

    await conn.query('DELETE FROM users WHERE id = ?', [targetId]);
    await conn.commit();
    conn.release();

    logActivity({
      userId: req.user.id,
      userName: `${req.user.prenom || ''} ${req.user.nom || ''}`.trim(),
      userRole: req.user.role,
      action: `Utilisateur supprimé : ${target.prenom} ${target.nom} (${target.role})`,
      type: 'utilisateur',
      ip: req.ip,
    });
    res.json({ message: 'Utilisateur supprimé.' });
  } catch (err) {
    await conn.rollback().catch(() => {});
    conn.release();
    console.error('deleteUser:', err);
    res.status(500).json({ message: 'Erreur lors de la suppression.' });
  }
};

const createUser = async (req, res) => {
  try {
    const { prenom, nom, email, password, role = 'client', telephone } = req.body;
    if (!prenom || !nom || !email || !password) {
      return res.status(400).json({ message: 'Prénom, nom, email et mot de passe sont obligatoires.' });
    }
    const [existing] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
    if (existing.length > 0) return res.status(400).json({ message: 'Cet email est déjà utilisé.' });

    const hash = await bcrypt.hash(password, 10);
    await pool.query(
      'INSERT INTO users (uuid, prenom, nom, email, password_hash, role, telephone, statut) VALUES (?,?,?,?,?,?,?,"actif")',
      [uuidv4(), prenom, nom, email, hash, role, telephone || null]
    );
    logActivity({ userId: req.user.id, userName: `${req.user.prenom || ''} ${req.user.nom || ''}`.trim(), userRole: req.user.role, action: `Utilisateur créé : ${prenom} ${nom} (${role})`, type: 'utilisateur', ip: req.ip });
    res.status(201).json({ message: 'Utilisateur créé avec succès.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const createPaiementManuel = async (req, res) => {
  try {
    const { commande_id, montant, methode, reference_externe, notes, type_paiement = 'apport' } = req.body;
    if (!commande_id || !montant || !methode) {
      return res.status(400).json({ message: 'commande_id, montant et méthode sont obligatoires.' });
    }
    const [commandes] = await pool.query('SELECT * FROM commandes WHERE id = ?', [commande_id]);
    if (commandes.length === 0) return res.status(404).json({ message: 'Commande introuvable.' });
    const commande = commandes[0];

    await pool.query(
      `INSERT INTO paiements (uuid, commande_id, user_id, montant, methode, reference_externe, type_paiement, notes, statut, valide_par, date_validation)
       VALUES (?,?,?,?,?,?,?,?,'confirme',?,NOW())`,
      [uuidv4(), commande_id, commande.user_id, montant, methode, reference_externe || null, type_paiement, notes || null, req.user.id]
    );

    const newMontant = parseFloat(commande.montant_paye) + parseFloat(montant);
    let newStatut = commande.statut;
    if (newStatut === 'en_attente') newStatut = 'paiement_recu';

    await pool.query('UPDATE commandes SET montant_paye = ?, statut = ? WHERE id = ?', [newMontant, newStatut, commande_id]);
    logActivity({ userId: req.user.id, userName: `${req.user.prenom || ''} ${req.user.nom || ''}`.trim(), userRole: req.user.role, action: `Paiement manuel de ${montant} $ confirmé — commande #${commande_id}`, type: 'paiement', entityId: commande_id, ip: req.ip });
    res.status(201).json({ message: 'Paiement enregistré et confirmé.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const createCommandeManuelle = async (req, res) => {
  try {
    const { user_id, logement_id } = req.body;
    if (!user_id || !logement_id) return res.status(400).json({ message: 'user_id et logement_id requis.' });

    const [logements] = await pool.query('SELECT * FROM logements WHERE id = ?', [logement_id]);
    if (logements.length === 0) return res.status(404).json({ message: 'Logement introuvable.' });

    const [existing] = await pool.query(
      'SELECT id FROM commandes WHERE user_id = ? AND logement_id = ? AND statut NOT IN ("rejete")',
      [user_id, logement_id]
    );
    if (existing.length > 0) return res.status(409).json({ message: 'Ce client a déjà une commande active pour ce logement.' });

    const numero = `PEN-${Date.now()}-${Math.floor(Math.random() * 9000 + 1000)}`;
    await pool.query(
      'INSERT INTO commandes (uuid, user_id, logement_id, numero_commande, montant_total, statut) VALUES (?,?,?,?,?,"en_attente")',
      [uuidv4(), user_id, logement_id, numero, logements[0].prix_total]
    );
    logActivity({ userId: req.user.id, userName: `${req.user.prenom || ''} ${req.user.nom || ''}`.trim(), userRole: req.user.role, action: `Commande manuelle créée : ${numero} pour user #${user_id}`, type: 'commande', ip: req.ip });
    res.status(201).json({ message: 'Commande créée.', numero_commande: numero });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const getJournal = async (req, res) => {
  try {
    const { type, q, date_debut, date_fin, page = 1, limit = 40 } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);

    let where = '1=1';
    const params = [];

    if (type && type !== 'tous') { where += ' AND type = ?'; params.push(type); }
    if (q) {
      where += ' AND (action LIKE ? OR user_nom LIKE ? OR details LIKE ?)';
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (date_debut) { where += ' AND DATE(created_at) >= ?'; params.push(date_debut); }
    if (date_fin)   { where += ' AND DATE(created_at) <= ?'; params.push(date_fin); }

    const [rows] = await pool.query(
      `SELECT * FROM journal_activites WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [...params, parseInt(limit), offset]
    );
    const [[{ total }]] = await pool.query(
      `SELECT COUNT(*) AS total FROM journal_activites WHERE ${where}`,
      params
    );

    res.json({ data: rows, total, page: parseInt(page), limit: parseInt(limit) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

module.exports = { getStats, getUsers, updateUser, deleteUser, createUser, createPaiementManuel, createCommandeManuelle, getJournal };
