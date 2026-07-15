const pool = require('../config/db');
const { v4: uuidv4 } = require('uuid');
const PDFDocument = require('pdfkit');
const { createNotification } = require('./notificationController');
const { logActivity } = require('../utils/activityLogger');
const email = require('../utils/emailService');

const APPORT_MIN = 6100;

const create = async (req, res) => {
  try {
    const { commande_id, montant, methode, reference_externe, type_paiement, notes } = req.body;
    const user_id   = req.user.id;
    const preuve    = req.file ? req.file.filename : null;
    const typePmt   = type_paiement || 'apport';
    const montantNum = parseFloat(montant);

    if (isNaN(montantNum) || montantNum <= 0) {
      return res.status(400).json({ message: 'Le montant doit être un nombre positif.' });
    }

    // Minimum apport initial
    if (typePmt === 'apport' && montantNum < APPORT_MIN) {
      return res.status(400).json({ message: `L'apport initial doit être d'au moins ${APPORT_MIN.toLocaleString('fr-FR')} USD.` });
    }

    const [commande] = await pool.query('SELECT * FROM commandes WHERE id = ? AND user_id = ?', [commande_id, user_id]);
    if (commande.length === 0) return res.status(404).json({ message: 'Commande non trouvée.' });
    const cmd = commande[0];

    // Cannot exceed montant_total (validated paid + pending + new)
    const [[{ pendingSum }]] = await pool.query(
      'SELECT COALESCE(SUM(montant), 0) AS pendingSum FROM paiements WHERE commande_id = ? AND statut = "en_attente"',
      [commande_id]
    );
    const alreadyPaid = parseFloat(cmd.montant_paye) || 0;
    const totalAfter  = alreadyPaid + parseFloat(pendingSum) + montantNum;
    if (totalAfter > parseFloat(cmd.montant_total)) {
      const restant = parseFloat(cmd.montant_total) - alreadyPaid - parseFloat(pendingSum);
      return res.status(400).json({
        message: `Ce montant dépasse le prix total du bien. Montant restant autorisé : ${Math.max(0, restant).toLocaleString('fr-FR')} USD.`,
      });
    }

    const id = uuidv4();
    await pool.query(
      `INSERT INTO paiements (uuid, commande_id, user_id, montant, methode, reference_externe, preuve_paiement, type_paiement, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, commande_id, user_id, montantNum, methode, reference_externe, preuve, typePmt, notes]
    );

    await pool.query(
      'UPDATE commandes SET statut = "paiement_recu" WHERE id = ? AND statut = "en_attente"',
      [commande_id]
    );

    logActivity({ userId: user_id, userName: `${req.user.prenom || ''} ${req.user.nom || ''}`.trim() || req.user.email, userRole: req.user.role, action: `Paiement de ${montantNum} $ soumis — commande #${commande_id}`, type: 'paiement', entityId: commande_id, ip: req.ip });
    res.status(201).json({ message: 'Paiement enregistré. En attente de validation.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const getMine = async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT p.*, c.numero_commande, c.montant_total, c.montant_paye,
              l.nom AS logement_nom
       FROM paiements p
       JOIN commandes c ON p.commande_id = c.id
       JOIN logements l ON c.logement_id = l.id
       WHERE p.user_id = ?
       ORDER BY p.created_at DESC`,
      [req.user.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const getAll = async (req, res) => {
  try {
    const { statut, page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;
    let query = `SELECT p.*, c.numero_commande, l.nom AS logement_nom,
                        u.nom AS user_nom, u.prenom AS user_prenom, u.email AS user_email
                 FROM paiements p
                 JOIN commandes c ON p.commande_id = c.id
                 JOIN logements l ON c.logement_id = l.id
                 JOIN users u ON p.user_id = u.id
                 WHERE 1=1`;
    const params = [];
    if (statut) { query += ' AND p.statut = ?'; params.push(statut); }
    query += ' ORDER BY p.created_at DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), parseInt(offset));

    const [rows] = await pool.query(query, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const validate = async (req, res) => {
  try {
    const { statut, notes } = req.body;
    await pool.query(
      'UPDATE paiements SET statut = ?, notes = ?, valide_par = ?, date_validation = NOW() WHERE id = ?',
      [statut, notes, req.user.id, req.params.id]
    );

    if (statut === 'confirme') {
      const [paiement] = await pool.query('SELECT * FROM paiements WHERE id = ?', [req.params.id]);
      if (paiement.length > 0) {
        const [commande] = await pool.query('SELECT * FROM commandes WHERE id = ?', [paiement[0].commande_id]);
        const newMontant = parseFloat(commande[0].montant_paye) + parseFloat(paiement[0].montant);
        await pool.query(
          'UPDATE commandes SET montant_paye = ?, statut = "en_validation" WHERE id = ?',
          [newMontant, paiement[0].commande_id]
        );
        await createNotification(
          paiement[0].user_id,
          'Paiement confirmé',
          `Votre paiement de ${Number(paiement[0].montant).toLocaleString()} USD a été confirmé.`,
          'succes', '/paiements'
        );
        // Email de confirmation
        const [[u]] = await pool.query('SELECT prenom, email FROM users WHERE id = ?', [paiement[0].user_id]);
        if (u) await email.sendPaiementValide({ to: u.email, prenom: u.prenom, numero: commande[0].numero_commande, montant: paiement[0].montant, statut: 'confirme' });
      }
    } else if (statut === 'rejete') {
      const [paiement] = await pool.query('SELECT * FROM paiements WHERE id = ?', [req.params.id]);
      if (paiement.length > 0) {
        await createNotification(
          paiement[0].user_id,
          'Paiement rejeté',
          `Votre paiement de ${Number(paiement[0].montant).toLocaleString()} USD a été rejeté.`,
          'erreur', '/paiements'
        );
        const [[cmd]] = await pool.query('SELECT numero_commande FROM commandes WHERE id = ?', [paiement[0].commande_id]);
        const [[u]]   = await pool.query('SELECT prenom, email FROM users WHERE id = ?', [paiement[0].user_id]);
        if (u && cmd) await email.sendPaiementValide({ to: u.email, prenom: u.prenom, numero: cmd.numero_commande, montant: paiement[0].montant, statut: 'rejete' });
      }
    }

    logActivity({ userId: req.user.id, userName: `${req.user.prenom || ''} ${req.user.nom || ''}`.trim() || req.user.email, userRole: req.user.role, action: `Paiement #${req.params.id} → "${statut}"`, type: 'paiement', entityId: req.params.id, ip: req.ip });
    res.json({ message: 'Paiement mis à jour.' });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const cancelPayment = async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM paiements WHERE id = ? AND user_id = ?',
      [req.params.id, req.user.id]
    );
    if (rows.length === 0) return res.status(404).json({ message: 'Paiement introuvable.' });

    const p = rows[0];
    if (p.statut !== 'en_attente') {
      return res.status(400).json({ message: 'Seuls les paiements en attente peuvent être annulés.' });
    }

    await pool.query('DELETE FROM paiements WHERE id = ?', [p.id]);

    // Si la commande n'a plus de paiements, la remettre à "en_attente"
    const [[{ cnt }]] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM paiements WHERE commande_id = ?',
      [p.commande_id]
    );
    if (cnt === 0) {
      await pool.query(
        'UPDATE commandes SET statut = "en_attente" WHERE id = ? AND statut = "paiement_recu"',
        [p.commande_id]
      );
    }

    logActivity({ userId: req.user.id, userName: `${req.user.prenom || ''} ${req.user.nom || ''}`.trim(), userRole: req.user.role, action: `Paiement #${p.id} annulé par le client`, type: 'paiement', entityId: p.commande_id, ip: req.ip });
    res.json({ message: 'Paiement annulé.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const updatePayment = async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM paiements WHERE id = ? AND user_id = ?',
      [req.params.id, req.user.id]
    );
    if (rows.length === 0) return res.status(404).json({ message: 'Paiement introuvable.' });

    const p = rows[0];
    if (p.statut !== 'en_attente') {
      return res.status(400).json({ message: 'Seuls les paiements en attente peuvent être modifiés.' });
    }

    const { montant, methode, reference_externe, type_paiement, notes } = req.body;
    const newMontant = montant ? parseFloat(montant) : parseFloat(p.montant);
    const newType    = type_paiement || p.type_paiement;
    const preuve     = req.file ? req.file.filename : p.preuve_paiement;

    // Minimum apport initial
    if (newType === 'apport' && newMontant < APPORT_MIN) {
      return res.status(400).json({ message: `L'apport initial doit être d'au moins ${APPORT_MIN.toLocaleString('fr-FR')} USD.` });
    }

    // Cannot exceed montant_total (exclude this paiement from pending sum)
    const [[cmd]] = await pool.query('SELECT montant_total, montant_paye FROM commandes WHERE id = ?', [p.commande_id]);
    const [[{ pendingSum }]] = await pool.query(
      'SELECT COALESCE(SUM(montant), 0) AS pendingSum FROM paiements WHERE commande_id = ? AND statut = "en_attente" AND id != ?',
      [p.commande_id, p.id]
    );
    const alreadyPaid = parseFloat(cmd.montant_paye) || 0;
    const totalAfter  = alreadyPaid + parseFloat(pendingSum) + newMontant;
    if (totalAfter > parseFloat(cmd.montant_total)) {
      const restant = parseFloat(cmd.montant_total) - alreadyPaid - parseFloat(pendingSum);
      return res.status(400).json({
        message: `Ce montant dépasse le prix total du bien. Montant restant autorisé : ${Math.max(0, restant).toLocaleString('fr-FR')} USD.`,
      });
    }

    await pool.query(
      `UPDATE paiements SET montant = ?, methode = ?, reference_externe = ?, type_paiement = ?, notes = ?, preuve_paiement = ? WHERE id = ?`,
      [newMontant, methode || p.methode, reference_externe ?? p.reference_externe, newType, notes ?? p.notes, preuve, p.id]
    );

    logActivity({ userId: req.user.id, userName: `${req.user.prenom || ''} ${req.user.nom || ''}`.trim(), userRole: req.user.role, action: `Paiement #${p.id} modifié par le client`, type: 'paiement', entityId: p.commande_id, ip: req.ip });
    res.json({ message: 'Paiement mis à jour.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* GET /api/paiements/:id/recu — génère un reçu PDF */
const getRecu = async (req, res) => {
  try {
    const [[pmt]] = await pool.query(
      `SELECT p.*,
              c.numero_commande, c.montant_total, c.montant_paye,
              u.prenom AS user_prenom, u.nom AS user_nom, u.email AS user_email, u.telephone AS user_telephone,
              l.nom AS logement_nom, l.code_produit, l.localite, l.province, l.type AS logement_type
       FROM paiements p
       JOIN commandes c ON p.commande_id = c.id
       JOIN users u ON p.user_id = u.id
       JOIN logements l ON c.logement_id = l.id
       WHERE p.id = ? AND p.user_id = ?`,
      [req.params.id, req.user.id]
    );

    if (!pmt) return res.status(404).json({ message: 'Paiement introuvable.' });
    if (pmt.statut !== 'confirme') return res.status(400).json({ message: 'Seuls les paiements confirmés ont un reçu.' });

    const methodeLabels = {
      mobile_money: 'Mobile Money',
      carte:        'Carte bancaire',
      virement:     'Virement bancaire',
      especes:      'Espèces',
    };
    const typeLabels = {
      apport:        'Apport initial',
      mensualite:    'Mensualité',
      frais_dossier: 'Frais de dossier',
      adhesion:      'Adhésion',
    };

    const recuNum = `RECU-${String(pmt.id).padStart(6, '0')}`;
    const dateEmission = new Date().toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' });
    const datePaiement = new Date(pmt.created_at).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' });
    const montantStr   = `${Number(pmt.montant).toLocaleString('fr-FR')} USD`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="recu-${recuNum}.pdf"`);

    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    doc.pipe(res);

    const W = doc.page.width;
    const pageH = doc.page.height;

    // ── Bande d'en-tête verte ──
    doc.rect(0, 0, W, 110).fill('#0f766e'); // teal-700

    // Nom société
    doc.fillColor('#ffffff').fontSize(22).font('Helvetica-Bold')
       .text('PÉNIEL IMMOBILIER', 50, 28, { width: W - 100 });
    doc.fontSize(10).font('Helvetica')
       .text('Agence immobilière — Kinshasa, RDC', 50, 56)
       .text('info@peniel-immo.com  |  www.peniel-immo.com', 50, 70);

    // Numéro reçu (à droite)
    doc.fontSize(11).font('Helvetica-Bold')
       .text(recuNum, W - 200, 36, { width: 150, align: 'right' });
    doc.fontSize(9).font('Helvetica')
       .text(`Émis le ${dateEmission}`, W - 200, 56, { width: 150, align: 'right' });

    // ── Titre ──
    doc.fillColor('#0f766e').fontSize(18).font('Helvetica-Bold')
       .text('REÇU DE PAIEMENT', 50, 130, { align: 'center', width: W - 100 });

    // Ligne décorative
    doc.moveTo(50, 158).lineTo(W - 50, 158).strokeColor('#0f766e').lineWidth(2).stroke();

    // ── Badge statut ──
    doc.roundedRect(W / 2 - 60, 165, 120, 26, 5).fill('#d1fae5'); // emerald-100
    doc.fillColor('#065f46').fontSize(11).font('Helvetica-Bold')
       .text('✓  CONFIRMÉ', W / 2 - 60, 172, { width: 120, align: 'center' });

    let y = 210;

    // ── Bloc client ──
    doc.rect(50, y, W - 100, 90).fill('#f8fafc').stroke('#e2e8f0');
    doc.fillColor('#475569').fontSize(9).font('Helvetica-Bold')
       .text('INFORMATIONS CLIENT', 65, y + 12);
    doc.fillColor('#1e293b').fontSize(10).font('Helvetica-Bold')
       .text(`${pmt.user_prenom} ${pmt.user_nom}`, 65, y + 28);
    doc.fillColor('#64748b').fontSize(9).font('Helvetica')
       .text(`Email : ${pmt.user_email}`, 65, y + 44)
       .text(`Téléphone : ${pmt.user_telephone || '—'}`, 65, y + 58);
    y += 105;

    // ── Bloc bien ──
    doc.rect(50, y, W - 100, 90).fill('#f8fafc').stroke('#e2e8f0');
    doc.fillColor('#475569').fontSize(9).font('Helvetica-Bold')
       .text('BIEN IMMOBILIER', 65, y + 12);
    doc.fillColor('#1e293b').fontSize(10).font('Helvetica-Bold')
       .text(pmt.logement_nom, 65, y + 28);
    doc.fillColor('#64748b').fontSize(9).font('Helvetica')
       .text(`Code produit : ${pmt.code_produit || '—'}`, 65, y + 44)
       .text(`Localité : ${pmt.localite || '—'}${pmt.province ? ', ' + pmt.province : ''}`, 65, y + 58)
       .text(`Commande : ${pmt.numero_commande}`, 65, y + 72);
    y += 105;

    // ── Tableau paiement ──
    const colW = (W - 100) / 2;
    const rows = [
      ['Date de paiement', datePaiement],
      ['Type de paiement', typeLabels[pmt.type_paiement] || pmt.type_paiement],
      ['Méthode de paiement', methodeLabels[pmt.methode] || pmt.methode],
      ['Référence externe', pmt.reference_externe || '—'],
    ];

    // En-tête tableau
    doc.rect(50, y, W - 100, 28).fill('#0f766e');
    doc.fillColor('#ffffff').fontSize(10).font('Helvetica-Bold')
       .text('Détails du paiement', 65, y + 9)
       .text('Valeur', 50 + colW + 15, y + 9);
    y += 28;

    rows.forEach((row, i) => {
      const bg = i % 2 === 0 ? '#f1f5f9' : '#ffffff';
      doc.rect(50, y, W - 100, 26).fill(bg);
      doc.fillColor('#374151').fontSize(9).font('Helvetica')
         .text(row[0], 65, y + 8);
      doc.fillColor('#1e293b').fontSize(9).font('Helvetica-Bold')
         .text(row[1], 50 + colW + 15, y + 8);
      y += 26;
    });

    // Ligne MONTANT
    doc.rect(50, y, W - 100, 36).fill('#0f766e');
    doc.fillColor('#ffffff').fontSize(12).font('Helvetica-Bold')
       .text('MONTANT PAYÉ', 65, y + 11)
       .text(montantStr, 50 + colW + 15, y + 11);
    y += 52;

    // Notes
    if (pmt.notes) {
      doc.fillColor('#64748b').fontSize(9).font('Helvetica-Oblique')
         .text(`Notes : ${pmt.notes}`, 50, y);
      y += 22;
    }

    // ── Pied de page ──
    const footerY = pageH - 80;
    doc.moveTo(50, footerY).lineTo(W - 50, footerY).strokeColor('#cbd5e1').lineWidth(1).stroke();
    doc.fillColor('#94a3b8').fontSize(8).font('Helvetica')
       .text('Ce document constitue un justificatif officiel de paiement délivré par Péniel Immobilier.', 50, footerY + 10, { align: 'center', width: W - 100 })
       .text('Conservez ce reçu pour vos archives. Pour toute question, contactez notre service client.', 50, footerY + 22, { align: 'center', width: W - 100 });

    doc.end();
  } catch (err) {
    console.error('getRecu:', err);
    if (!res.headersSent) res.status(500).json({ message: 'Erreur lors de la génération du reçu.' });
  }
};

module.exports = { create, getMine, getAll, validate, cancelPayment, updatePayment, getRecu };
