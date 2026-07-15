/**
 * Génération PDF — Péniel Immobilier
 * CDC §5.5 : Bon de commande, Facture proforma, Contrat de vente, Quittance notariale
 *
 * Chaque document inclut une empreinte numérique SHA-256 calculée sur les
 * données métier clés (numéro de commande, montant, date, bénéficiaire).
 * Elle permet de vérifier l'authenticité du document sans PKI complète.
 */

const PDFDocument = require('pdfkit');
const crypto      = require('crypto');

function buildFingerprint(data) {
  const payload = JSON.stringify(data, Object.keys(data).sort());
  return crypto.createHash('sha256').update(payload).digest('hex');
}

function drawFingerprint(doc, fingerprint, y) {
  const pageW = doc.page.width;
  doc.fill('#94a3b8').fontSize(6.5).font('Helvetica')
    .text(`Empreinte numérique SHA-256 : ${fingerprint}`, 50, y, {
      align: 'center', width: pageW - 100,
    });
  doc.fill('#94a3b8').fontSize(6).font('Helvetica')
    .text('Vérifiable sur penielimmobilier.com/verifier-document', 50, y + 10, {
      align: 'center', width: pageW - 100,
    });
}

const BRAND_COLOR  = '#059669'; // vert émeraude
const BRAND_DARK   = '#1e293b';
const BRAND_LIGHT  = '#f0fdf4';

function formatDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' });
}

function formatMontant(n) {
  return `${Number(n || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} USD`;
}

/* ── Entête commune ── */
function drawHeader(doc, titre, soustitre = '') {
  doc.rect(0, 0, doc.page.width, 90).fill(BRAND_COLOR);
  doc.fill('#fff').fontSize(20).font('Helvetica-Bold').text('PÉNIEL IMMOBILIER', 50, 22, { align: 'center', width: doc.page.width - 100 });
  doc.fontSize(10).font('Helvetica').text('Peniel-Kikimi · Commune de la N\'Sele · Kinshasa, RDC', 50, 46, { align: 'center', width: doc.page.width - 100 });

  doc.fill(BRAND_DARK).fontSize(16).font('Helvetica-Bold').text(titre, 50, 110, { align: 'center', width: doc.page.width - 100 });
  if (soustitre) {
    doc.fill('#64748b').fontSize(10).font('Helvetica').text(soustitre, 50, 130, { align: 'center', width: doc.page.width - 100 });
  }
  return 160;
}

/* ── Ligne séparatrice ── */
function hr(doc, y) {
  doc.strokeColor('#e2e8f0').lineWidth(1).moveTo(50, y).lineTo(doc.page.width - 50, y).stroke();
  return y + 10;
}

/* ── Bloc info bicolonne ── */
function infoBlock(doc, y, left, right) {
  const col = (doc.page.width - 100) / 2;
  let maxY = y;

  const drawCol = (entries, x) => {
    let cy = y;
    entries.forEach(([label, value]) => {
      doc.fill('#64748b').fontSize(8).font('Helvetica-Bold').text(label.toUpperCase(), x, cy);
      doc.fill(BRAND_DARK).fontSize(9).font('Helvetica').text(value || '—', x, cy + 11, { width: col - 10 });
      cy += 30;
    });
    maxY = Math.max(maxY, cy);
  };

  drawCol(left,  50);
  drawCol(right, 50 + col + 10);
  return maxY;
}

/* ─────────────────────────────────────────────── */
/* BON DE COMMANDE                                 */
/* ─────────────────────────────────────────────── */
function genBonCommande(res, { commande: c, paiements }) {
  const doc = new PDFDocument({ size: 'A4', margin: 50, bufferPages: true });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="bon-commande-${c.numero_commande}.pdf"`);
  doc.pipe(res);

  let y = drawHeader(doc, 'BON DE COMMANDE', `Référence : ${c.numero_commande}`);

  y = hr(doc, y);

  // Client & Logement
  y = infoBlock(doc, y + 5, [
    ['Client',     `${c.user_prenom} ${c.user_nom}`],
    ['Email',      c.user_email],
    ['Téléphone',  c.user_telephone || '—'],
    ['Nationalité', c.nationalite || '—'],
  ], [
    ['Logement',   c.logement_nom],
    ['Référence',  c.code_produit],
    ['Superficie', `${c.superficie} m²`],
    ['Localité',   `${c.localite}, ${c.province}`],
  ]);

  y = hr(doc, y + 10);

  // Conditions financières
  doc.fill(BRAND_DARK).fontSize(11).font('Helvetica-Bold').text('Conditions financières', 50, y + 10);
  y += 30;

  const rows = [
    ['Prix total', formatMontant(c.montant_total)],
    ['Frais de réservation (clé de validation)', formatMontant(c.cle_validation)],
    ['Mensualité', `${formatMontant(c.mensualite)} / mois`],
    ['Durée de remboursement', `${c.duree_paiement || 240} mois (${Math.round((c.duree_paiement || 240) / 12)} ans)`],
    ['Délai de livraison', `${c.disponibilite_mois || '—'} mois`],
  ];

  rows.forEach(([label, val]) => {
    doc.fill('#64748b').fontSize(9).font('Helvetica').text(label, 60, y);
    doc.fill(BRAND_DARK).fontSize(9).font('Helvetica-Bold').text(val, 300, y);
    y += 20;
  });

  y = hr(doc, y + 5);

  // Paiements effectués
  if (paiements.length > 0) {
    doc.fill(BRAND_DARK).fontSize(11).font('Helvetica-Bold').text('Paiements reçus', 50, y + 10);
    y += 30;
    doc.fill('#64748b').fontSize(8).font('Helvetica').text('Date', 60, y);
    doc.text('Mode', 180, y);
    doc.text('Type', 280, y);
    doc.text('Montant', 420, y);
    y += 14;
    hr(doc, y); y += 5;

    paiements.forEach(p => {
      doc.fill(BRAND_DARK).fontSize(9).font('Helvetica').text(formatDate(p.created_at), 60, y);
      doc.text(p.methode || '—', 180, y);
      doc.text(p.type_paiement || '—', 280, y);
      doc.text(formatMontant(p.montant), 420, y);
      y += 18;
    });
  }

  y = hr(doc, y + 10);

  // Statut
  doc.fill('#64748b').fontSize(9).font('Helvetica').text(`Statut de la commande : `, 50, y + 10);
  doc.fill(BRAND_COLOR).fontSize(9).font('Helvetica-Bold').text(c.statut.toUpperCase(), 165, y + 10);
  doc.fill('#64748b').fontSize(9).font('Helvetica').text(`Document généré le : ${formatDate(new Date())}`, 50, y + 25);

  // Empreinte numérique + pied de page
  const fp = buildFingerprint({ numero: c.numero_commande, montant: c.montant_total, client: c.user_email, date: new Date().toISOString().slice(0, 10), type: 'bon_commande' });
  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i++) {
    doc.switchToPage(i);
    const baseY = doc.page.height - 52;
    doc.fill('#94a3b8').fontSize(8).text(
      'Péniel Immobilier · info@penielimmobilier.com · Kinshasa, RDC',
      50, baseY, { align: 'center', width: doc.page.width - 100 }
    );
    drawFingerprint(doc, fp, baseY + 12);
  }

  doc.end();
}

/* ─────────────────────────────────────────────── */
/* FACTURE PROFORMA                                */
/* ─────────────────────────────────────────────── */
function genFactureProforma(res, { commande: c, paiements }) {
  const doc = new PDFDocument({ size: 'A4', margin: 50, bufferPages: true });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="facture-proforma-${c.numero_commande}.pdf"`);
  doc.pipe(res);

  const refFacture = `FP-${c.numero_commande}-${new Date().getFullYear()}`;
  let y = drawHeader(doc, 'FACTURE PROFORMA', `Réf. ${refFacture}`);
  y = hr(doc, y);

  y = infoBlock(doc, y + 5, [
    ['Émetteur',  'Péniel Immobilier SCI'],
    ['Adresse',   'Peniel-Kikimi, N\'Sele, Kinshasa'],
    ['Contact',   'info@penielimmobilier.com'],
  ], [
    ['Client',    `${c.user_prenom} ${c.user_nom}`],
    ['Email',     c.user_email],
    ['Téléphone', c.user_telephone || '—'],
  ]);

  y = hr(doc, y + 10);

  doc.fill(BRAND_DARK).fontSize(11).font('Helvetica-Bold').text('Détail de la prestation', 50, y + 10);
  y += 32;

  // En-tête tableau
  doc.rect(50, y, doc.page.width - 100, 20).fill(BRAND_COLOR);
  doc.fill('#fff').fontSize(9).font('Helvetica-Bold');
  doc.text('Description', 60, y + 6);
  doc.text('Montant', 450, y + 6);
  y += 22;

  const lignes = [
    [`Logement : ${c.logement_nom} (${c.code_produit})`, formatMontant(c.montant_total)],
    [`Frais de réservation réglés`, formatMontant(c.cle_validation)],
    [`Solde restant (${c.duree_paiement || 240} mensualités)`, formatMontant(c.montant_total - (c.cle_validation || 0))],
  ];

  lignes.forEach(([desc, val], idx) => {
    if (idx % 2 === 0) doc.rect(50, y, doc.page.width - 100, 18).fill('#f8fafc');
    doc.fill(BRAND_DARK).fontSize(9).font('Helvetica').text(desc, 60, y + 5);
    doc.text(val, 430, y + 5, { width: 80, align: 'right' });
    y += 20;
  });

  y = hr(doc, y + 10);
  doc.fill(BRAND_DARK).fontSize(10).font('Helvetica-Bold').text(`Total : ${formatMontant(c.montant_total)}`, 50, y + 10, { align: 'right', width: doc.page.width - 100 });

  doc.fill('#64748b').fontSize(8).font('Helvetica').text('Ce document est une facture proforma et ne constitue pas un acte de vente définitif.', 50, y + 35, { align: 'center', width: doc.page.width - 100 });
  doc.text(`Émis le ${formatDate(new Date())}`, 50, y + 50, { align: 'center', width: doc.page.width - 100 });

  const fpF = buildFingerprint({ numero: c.numero_commande, montant: c.montant_total, client: c.user_email, date: new Date().toISOString().slice(0, 10), type: 'facture_proforma' });
  drawFingerprint(doc, fpF, y + 70);

  doc.end();
}

/* ─────────────────────────────────────────────── */
/* CONTRAT DE VENTE                                */
/* ─────────────────────────────────────────────── */
function genContrat(res, { commande: c }) {
  const doc = new PDFDocument({ size: 'A4', margin: 50, bufferPages: true });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="contrat-vente-${c.numero_commande}.pdf"`);
  doc.pipe(res);

  let y = drawHeader(doc, 'CONTRAT DE VENTE EN ÉTAT FUTUR D\'ACHÈVEMENT', `Commande : ${c.numero_commande}`);
  y = hr(doc, y);

  doc.fill(BRAND_DARK).fontSize(10).font('Helvetica').text(
    `Entre les soussignés :\n\nD'une part, la Société Civile Immobilière PÉNIEL IMMOBILIER, sise à Peniel-Kikimi, Commune de la N'Sele, Province de Kinshasa, RDC, ci-après dénommée "le Vendeur".\n\nD'autre part, ${c.user_prenom} ${c.user_nom}, résidant à ${c.user_adresse || '—'}, ci-après dénommé(e) "l'Acquéreur".`,
    50, y + 10, { width: doc.page.width - 100 }
  );

  y += 110;
  doc.fill(BRAND_DARK).fontSize(11).font('Helvetica-Bold').text('ARTICLE 1 — OBJET DU CONTRAT', 50, y);
  y += 18;
  doc.fill(BRAND_DARK).fontSize(9.5).font('Helvetica').text(
    `Le présent contrat a pour objet la vente en état futur d'achèvement du bien immobilier suivant :\n• Désignation : ${c.logement_nom}\n• Référence produit : ${c.code_produit}\n• Superficie : ${c.superficie} m²\n• Localisation : ${c.logement_adresse || `${c.localite}, ${c.province}`}`,
    50, y, { width: doc.page.width - 100 }
  );

  y += 80;
  doc.fill(BRAND_DARK).fontSize(11).font('Helvetica-Bold').text('ARTICLE 2 — PRIX ET MODALITÉS DE PAIEMENT', 50, y);
  y += 18;
  doc.fill(BRAND_DARK).fontSize(9.5).font('Helvetica').text(
    `Le prix total de vente est fixé à ${formatMontant(c.montant_total)}.\n\nL'Acquéreur s'engage à payer :\n• Des frais de réservation (clé de validation) de ${formatMontant(c.cle_validation)} dès la signature du présent contrat.\n• Des mensualités de ${formatMontant(c.mensualite)} par mois pendant ${c.duree_paiement || 240} mois (${Math.round((c.duree_paiement || 240) / 12)} ans).`,
    50, y, { width: doc.page.width - 100 }
  );

  y += 100;
  doc.fill(BRAND_DARK).fontSize(11).font('Helvetica-Bold').text('ARTICLE 3 — DÉLAI DE LIVRAISON', 50, y);
  y += 18;
  doc.fill(BRAND_DARK).fontSize(9.5).font('Helvetica').text(
    `Le Vendeur s'engage à livrer le bien dans un délai de ${c.disponibilite_mois || '—'} mois à compter de la date de signature du présent contrat, sous réserve de force majeure.`,
    50, y, { width: doc.page.width - 100 }
  );

  y += 50;
  doc.fill(BRAND_DARK).fontSize(11).font('Helvetica-Bold').text('ARTICLE 4 — CLAUSE DE RÉSILIATION', 50, y);
  y += 18;
  doc.fill(BRAND_DARK).fontSize(9.5).font('Helvetica').text(
    `En cas de non-paiement de plus de 3 mensualités consécutives, le présent contrat pourra être résilié de plein droit après mise en demeure restée sans effet pendant 30 jours. Les sommes versées seront retenues à titre d'indemnités, conformément à la loi foncière congolaise.`,
    50, y, { width: doc.page.width - 100 }
  );

  y += 70;
  hr(doc, y);

  // Signatures
  y += 15;
  doc.fill(BRAND_DARK).fontSize(10).font('Helvetica-Bold').text('Fait à Kinshasa, le ______________________', 50, y);
  y += 30;
  doc.fill(BRAND_DARK).fontSize(9).font('Helvetica');
  doc.text('Pour le Vendeur\nPÉNIEL IMMOBILIER\n\n\n________________________', 50, y, { width: 200 });
  doc.text(`Pour l'Acquéreur\n${c.user_prenom} ${c.user_nom}\n\n\n________________________`, 320, y, { width: 200 });

  const fpC = buildFingerprint({ numero: c.numero_commande, montant: c.montant_total, client: c.user_email, date: new Date().toISOString().slice(0, 10), type: 'contrat' });
  drawFingerprint(doc, fpC, y + 100);

  doc.end();
}

/* ─────────────────────────────────────────────── */
/* QUITTANCE NOTARIALE                             */
/* ─────────────────────────────────────────────── */
function genQuittance(res, { commande: c, paiements }) {
  const doc = new PDFDocument({ size: 'A4', margin: 50, bufferPages: true });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="quittance-${c.numero_commande}.pdf"`);
  doc.pipe(res);

  const totalPaye = paiements.reduce((s, p) => s + Number(p.montant), 0);
  const refQ = `QN-${c.numero_commande}-${Date.now()}`;

  let y = drawHeader(doc, 'QUITTANCE NOTARIALE', `Réf. ${refQ}`);
  y = hr(doc, y);

  doc.fill(BRAND_DARK).fontSize(10).font('Helvetica').text(
    `Je soussigné(e), Notaire officiant auprès de Péniel Immobilier, certifie avoir reçu de :`,
    50, y + 10, { width: doc.page.width - 100 }
  );
  y += 30;

  doc.fill(BRAND_DARK).fontSize(10).font('Helvetica-Bold').text(
    `${c.user_prenom} ${c.user_nom}`, 50, y
  );
  doc.fill('#64748b').fontSize(9).font('Helvetica').text(
    `${c.user_email} · ${c.user_telephone || '—'}`, 50, y + 15
  );
  y += 40;

  doc.fill(BRAND_DARK).fontSize(10).font('Helvetica').text('La somme de :', 50, y);
  doc.fill(BRAND_COLOR).fontSize(14).font('Helvetica-Bold').text(formatMontant(totalPaye), 130, y - 2);
  y += 30;

  doc.fill(BRAND_DARK).fontSize(10).font('Helvetica').text(
    `Au titre des paiements effectués pour le bien immobilier suivant :`,
    50, y, { width: doc.page.width - 100 }
  );
  y += 20;
  doc.fill(BRAND_DARK).fontSize(9.5).font('Helvetica').text(
    `• ${c.logement_nom} (${c.code_produit})\n• Localisation : ${c.localite}, ${c.province}\n• Commande n° : ${c.numero_commande}`,
    60, y, { width: doc.page.width - 120 }
  );
  y += 60;

  y = hr(doc, y);

  // Tableau des paiements
  doc.fill(BRAND_DARK).fontSize(10).font('Helvetica-Bold').text('Détail des paiements', 50, y + 10);
  y += 30;
  doc.rect(50, y, doc.page.width - 100, 18).fill(BRAND_COLOR);
  doc.fill('#fff').fontSize(8).font('Helvetica-Bold').text('Date', 60, y + 5);
  doc.text('Mode', 160, y + 5);
  doc.text('Type', 250, y + 5);
  doc.text('Montant', 440, y + 5);
  y += 20;

  paiements.forEach((p, i) => {
    if (i % 2 === 0) doc.rect(50, y, doc.page.width - 100, 16).fill('#f8fafc');
    doc.fill(BRAND_DARK).fontSize(8).font('Helvetica').text(formatDate(p.created_at), 60, y + 4);
    doc.text(p.methode || '—', 160, y + 4);
    doc.text(p.type_paiement || '—', 250, y + 4);
    doc.text(formatMontant(p.montant), 430, y + 4, { width: 80, align: 'right' });
    y += 18;
  });

  y = hr(doc, y + 5);
  doc.fill(BRAND_DARK).fontSize(10).font('Helvetica-Bold').text(`TOTAL : ${formatMontant(totalPaye)}`, 50, y + 8, { align: 'right', width: doc.page.width - 100 });

  y += 50;
  doc.fill(BRAND_DARK).fontSize(9).font('Helvetica').text(
    `Cette quittance est délivrée conformément au droit immobilier congolais (Loi Foncière) et atteste du bon encaissement des sommes mentionnées.\n\nFait à Kinshasa, le ${formatDate(new Date())}`,
    50, y + 10, { width: doc.page.width - 100 }
  );

  y += 70;
  doc.fill(BRAND_DARK).fontSize(9).font('Helvetica');
  doc.text('Signature & Cachet du Notaire\n\n\n________________________', 320, y, { width: 200 });

  const fpQ = buildFingerprint({ numero: c.numero_commande, totalPaye, client: c.user_email, date: new Date().toISOString().slice(0, 10), type: 'quittance' });
  drawFingerprint(doc, fpQ, y + 100);

  doc.end();
}

/* ── Dispatcher principal ── */
function generatePDF(res, type, data) {
  switch (type) {
    case 'bon_commande':    return genBonCommande(res, data);
    case 'facture_proforma': return genFactureProforma(res, data);
    case 'contrat':         return genContrat(res, data);
    case 'quittance':       return genQuittance(res, data);
    default:
      res.status(400).json({ message: 'Type de document invalide.' });
  }
}

module.exports = { generatePDF };
