const router = require('express').Router();
const pool = require('../config/db');
const { verifyToken, isAdmin } = require('../middleware/auth');

pool.query(`
  CREATE TABLE IF NOT EXISTS faqs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    question TEXT NOT NULL,
    reponse TEXT NOT NULL,
    categorie VARCHAR(50) DEFAULT 'general',
    ordre INT DEFAULT 0,
    actif BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )
`).catch(() => {});

// Public — liste des FAQs actives
router.get('/', async (req, res) => {
  try {
    const { categorie } = req.query;
    let q = 'SELECT * FROM faqs WHERE actif = TRUE';
    const params = [];
    if (categorie) { q += ' AND categorie = ?'; params.push(categorie); }
    q += ' ORDER BY categorie, ordre ASC';
    const [rows] = await pool.query(q, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
});

// Admin — CRUD FAQs
router.post('/', verifyToken, isAdmin, async (req, res) => {
  const { question, reponse, categorie = 'general', ordre = 0 } = req.body;
  if (!question || !reponse) return res.status(400).json({ message: 'Question et réponse requises.' });
  try {
    await pool.query('INSERT INTO faqs (question, reponse, categorie, ordre) VALUES (?,?,?,?)', [question, reponse, categorie, ordre]);
    res.status(201).json({ message: 'FAQ créée.' });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
});

router.put('/:id', verifyToken, isAdmin, async (req, res) => {
  const { question, reponse, categorie, ordre, actif } = req.body;
  try {
    await pool.query(
      'UPDATE faqs SET question=?, reponse=?, categorie=?, ordre=?, actif=? WHERE id=?',
      [question, reponse, categorie, ordre, actif, req.params.id]
    );
    res.json({ message: 'FAQ mise à jour.' });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
});

router.delete('/:id', verifyToken, isAdmin, async (req, res) => {
  try {
    await pool.query('DELETE FROM faqs WHERE id = ?', [req.params.id]);
    res.json({ message: 'FAQ supprimée.' });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
});

module.exports = router;
