const pool = require('../config/db');

function applyRules(row) {
  if (row.categorie === 'souscription') {
    if (Number(row.prix_total) > 6100) row.cle_validation = 6100;
    if (row.mensualite) row.mensualite = Math.round(Number(row.mensualite) * 1.3 * 100) / 100;
  }
  return row;
}

const getAll = async (req, res) => {
  try {
    const { type, statut, search, localite, prix_min, prix_max, surface_min, surface_max, chambres } = req.query;
    let where = 'WHERE 1=1';
    const params = [];
    if (type)        { where += ' AND type = ?';                                                                      params.push(type); }
    if (statut)      { where += ' AND statut = ?';                                                                    params.push(statut); }
    if (search)      { where += ' AND (nom LIKE ? OR code_produit LIKE ? OR localite LIKE ? OR description LIKE ?)'; params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`); }
    if (localite)    { where += ' AND localite = ?';                                                                  params.push(localite); }
    if (prix_min)    { where += ' AND prix_total >= ?';                                                               params.push(Number(prix_min)); }
    if (prix_max)    { where += ' AND prix_total <= ?';                                                               params.push(Number(prix_max)); }
    if (surface_min) { where += ' AND superficie >= ?';                                                               params.push(Number(surface_min)); }
    if (surface_max) { where += ' AND superficie <= ?';                                                               params.push(Number(surface_max)); }
    if (chambres)    { where += ' AND nb_chambres >= ?';                                                              params.push(Number(chambres)); }

    // Disponible items always first, then by creation date
    const orderBy = 'ORDER BY CASE WHEN statut = "disponible" THEN 0 ELSE 1 END, created_at DESC';

    if (req.query.page !== undefined) {
      const page   = Math.max(1, parseInt(req.query.page) || 1);
      const limit  = Math.min(48, Math.max(1, parseInt(req.query.limit) || 12));
      const offset = (page - 1) * limit;
      const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM logements ${where}`, params);
      const [rows] = await pool.query(
        `SELECT * FROM logements ${where} ${orderBy} LIMIT ? OFFSET ?`,
        [...params, limit, offset]
      );
      return res.json({ data: rows.map(applyRules), total, page, limit, totalPages: Math.ceil(total / limit) });
    }

    // Legacy (no page param): return plain array, disponible first
    const [rows] = await pool.query(`SELECT * FROM logements ${where} ${orderBy}`, params);
    res.json(rows.map(applyRules));
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const getOne = async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM logements WHERE id = ? OR code_produit = ?', [req.params.id, req.params.id]);
    if (rows.length === 0) return res.status(404).json({ message: 'Logement non trouvé.' });
    res.json(applyRules(rows[0]));
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const create = async (req, res) => {
  try {
    const {
      code_produit, nom, type, superficie, nb_chambres, nb_salles_eau, prix_total,
      cle_validation, mensualite, loyer_mensuel, duree_paiement, localite, province,
      adresse, description, disponibilite_mois, statut, features, categorie,
    } = req.body;

    if (!code_produit || !nom || !type || !prix_total) {
      return res.status(400).json({ message: 'Les champs code_produit, nom, type et prix_total sont obligatoires.' });
    }

    const newImages = (req.files || []).map(f => f.filename);

    await pool.query(
      `INSERT INTO logements (code_produit, nom, type, superficie, nb_chambres, nb_salles_eau, prix_total,
        cle_validation, mensualite, loyer_mensuel, duree_paiement, localite, province, adresse,
        description, disponibilite_mois, statut, features, images, categorie)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        code_produit, nom, type, superficie || null, nb_chambres || 0, nb_salles_eau || 0, prix_total,
        cle_validation || null, mensualite || null, loyer_mensuel || null, duree_paiement || 240,
        localite || null, province || null, adresse || null, description || null,
        disponibilite_mois || null, statut || 'disponible',
        JSON.stringify((() => { try { return typeof features === 'string' ? JSON.parse(features || '[]') : (features || []); } catch { return []; } })()),
        JSON.stringify(newImages),
        categorie || 'souscription',
      ]
    );
    res.status(201).json({ message: 'Logement créé avec succès.' });
  } catch (err) {
    console.error('[logement create]', err);
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Ce code produit est déjà utilisé par un autre logement.' });
    }
    res.status(500).json({ message: err.message || 'Erreur serveur.' });
  }
};

const update = async (req, res) => {
  try {
    const {
      code_produit, nom, type, superficie, nb_chambres, nb_salles_eau, prix_total,
      cle_validation, mensualite, loyer_mensuel, duree_paiement, localite, province,
      adresse, description, disponibilite_mois, statut, features, existing_images, categorie,
    } = req.body;

    const newFiles = (req.files || []).map(f => f.filename);
    let kept = [];
    try { kept = JSON.parse(existing_images || '[]'); } catch {}
    const allImages = [...kept, ...newFiles];

    const str  = v => v !== undefined && v !== null && v !== '';
    const num  = v => str(v) && !isNaN(v);

    const fields = {
      ...(str(code_produit)       && { code_produit }),
      ...(str(nom)                && { nom }),
      ...(str(type)               && { type }),
      ...(num(superficie)         && { superficie }),
      ...(num(nb_chambres)        && { nb_chambres }),
      ...(num(nb_salles_eau)      && { nb_salles_eau }),
      ...(num(prix_total)         && { prix_total }),
      ...(num(cle_validation)     && { cle_validation }),
      ...(num(mensualite)         && { mensualite }),
      ...(num(loyer_mensuel)      && { loyer_mensuel }),
      ...(num(duree_paiement)     && { duree_paiement }),
      ...(str(localite)           && { localite }),
      ...(str(province)           && { province }),
      ...(str(adresse)            && { adresse }),
      ...(str(description)        && { description }),
      ...(num(disponibilite_mois) && { disponibilite_mois }),
      ...(str(statut)             && { statut }),
      ...(str(categorie)          && { categorie }),
      images: JSON.stringify(allImages),
    };

    if (str(features)) fields.features = JSON.stringify(typeof features === 'string' ? JSON.parse(features) : features);

    if (Object.keys(fields).length === 0) {
      return res.status(400).json({ message: 'Aucun champ à mettre à jour.' });
    }

    const keys   = Object.keys(fields).map(k => `${k} = ?`).join(', ');
    const values = [...Object.values(fields), req.params.id];
    await pool.query(`UPDATE logements SET ${keys} WHERE id = ?`, values);
    res.json({ message: 'Logement mis à jour.' });
  } catch (err) {
    console.error('[logement update]', err);
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Ce code produit est déjà utilisé par un autre logement.' });
    }
    res.status(500).json({ message: err.message || 'Erreur serveur.' });
  }
};

const remove = async (req, res) => {
  try {
    await pool.query('DELETE FROM logements WHERE id = ?', [req.params.id]);
    res.json({ message: 'Logement supprimé.' });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

module.exports = { getAll, getOne, create, update, remove };
