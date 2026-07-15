const nodemailer = require('nodemailer');

const ENABLED = process.env.MAIL_ENABLED === 'true';

const transporter = ENABLED ? nodemailer.createTransport({
  host:   process.env.MAIL_HOST   || 'smtp.gmail.com',
  port:   Number(process.env.MAIL_PORT) || 587,
  secure: false,
  auth: {
    user: process.env.MAIL_USER,
    pass: process.env.MAIL_PASS,
  },
}) : null;

function template(title, body, cta = null) {
  return `
<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8"><style>
  body { font-family: 'Segoe UI', Arial, sans-serif; background:#f8fafc; margin:0; padding:0; }
  .wrap { max-width:600px; margin:30px auto; background:#fff; border-radius:16px; overflow:hidden; box-shadow:0 4px 24px rgba(0,0,0,.08); }
  .header { background:linear-gradient(135deg,#059669,#0d9488); padding:28px 32px; text-align:center; }
  .header h1 { color:#fff; margin:0; font-size:20px; font-weight:700; letter-spacing:.5px; }
  .header p  { color:rgba(255,255,255,.7); margin:4px 0 0; font-size:13px; }
  .body   { padding:32px; color:#334155; }
  .body h2 { font-size:18px; color:#1e293b; margin:0 0 12px; }
  .body p  { font-size:14px; line-height:1.7; margin:0 0 16px; }
  .cta    { display:inline-block; background:#059669; color:#fff; text-decoration:none; padding:12px 28px; border-radius:10px; font-weight:700; font-size:14px; margin:8px 0 16px; }
  .footer { background:#f1f5f9; padding:16px 32px; text-align:center; color:#94a3b8; font-size:12px; }
  .footer a { color:#059669; text-decoration:none; }
</style></head>
<body>
  <div class="wrap">
    <div class="header">
      <h1>🏠 PÉNIEL IMMOBILIER</h1>
      <p>Kinshasa, RDC · peniel-immo.com</p>
    </div>
    <div class="body">
      <h2>${title}</h2>
      ${body}
      ${cta ? `<a href="${cta.url}" class="cta">${cta.label}</a>` : ''}
    </div>
    <div class="footer">
      Péniel Immobilier · Peniel-Kikimi, Commune de la Nsele, Kinshasa<br>
      <a href="mailto:info@penielimmobilier.com">info@penielimmobilier.com</a>
    </div>
  </div>
</body></html>`;
}

async function send({ to, subject, html }) {
  if (!ENABLED || !transporter) {
    console.log(`[EMAIL DISABLED] To: ${to} | Subject: ${subject}`);
    return;
  }
  try {
    await transporter.sendMail({
      from:    process.env.MAIL_FROM || '"Péniel Immobilier" <no-reply@peniel-immo.com>',
      to, subject, html,
    });
  } catch (err) {
    console.error('[EMAIL ERROR]', err.message);
  }
}

/* ── Templates métier ── */

async function sendPaiementValide({ to, prenom, numero, montant, statut }) {
  const ok = statut === 'confirme';
  await send({
    to,
    subject: ok ? '✅ Paiement confirmé — Péniel Immobilier' : '❌ Paiement rejeté — Péniel Immobilier',
    html: template(
      ok ? 'Votre paiement a été confirmé !' : 'Votre paiement a été rejeté',
      `<p>Bonjour <strong>${prenom}</strong>,</p>
       <p>${ok
         ? `Votre paiement de <strong>${Number(montant).toLocaleString('fr-FR')} $</strong> pour la commande <strong>${numero}</strong> a bien été <strong>confirmé</strong> par notre équipe.`
         : `Votre paiement de <strong>${Number(montant).toLocaleString('fr-FR')} $</strong> pour la commande <strong>${numero}</strong> a été <strong>rejeté</strong>. Veuillez contacter notre équipe pour plus d'informations.`
       }</p>`,
      { url: `${process.env.CLIENT_URL}/paiements`, label: 'Voir mes paiements' }
    ),
  });
}

async function sendStatutCommande({ to, prenom, numero, statut }) {
  const labels = {
    paiement_recu: 'Paiement reçu',
    en_validation: 'En cours de validation juridique',
    valide: 'Dossier validé — félicitations !',
    rejete: 'Dossier rejeté',
    livre: 'Bien livré — bienvenue chez vous !',
  };
  const label = labels[statut] || statut;
  await send({
    to,
    subject: `Commande ${numero} — ${label}`,
    html: template(
      `Mise à jour de votre commande`,
      `<p>Bonjour <strong>${prenom}</strong>,</p>
       <p>Votre commande <strong>${numero}</strong> vient de passer au statut : <strong>${label}</strong>.</p>
       <p>Connectez-vous à votre espace client pour suivre l'avancement de votre dossier.</p>`,
      { url: `${process.env.CLIENT_URL}/commandes`, label: 'Voir ma commande' }
    ),
  });
}

async function sendMessageReponse({ to, prenom, sujet }) {
  await send({
    to,
    subject: '💬 Réponse à votre message — Péniel Immobilier',
    html: template(
      'L\'équipe a répondu à votre message',
      `<p>Bonjour <strong>${prenom}</strong>,</p>
       <p>Notre équipe a répondu à votre message concernant : <em>"${sujet}"</em>.</p>
       <p>Consultez votre espace messages pour lire la réponse.</p>`,
      { url: `${process.env.CLIENT_URL}/messages`, label: 'Voir la réponse' }
    ),
  });
}

async function sendRdvPlanifie({ to, prenom, dateRdv, lieu }) {
  const dateStr = new Date(dateRdv).toLocaleString('fr-FR', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
  await send({
    to,
    subject: '📅 Rendez-vous notaire planifié — Péniel Immobilier',
    html: template(
      'Un rendez-vous notaire a été fixé',
      `<p>Bonjour <strong>${prenom}</strong>,</p>
       <p>Un rendez-vous avec notre notaire a été planifié pour votre dossier :</p>
       <p>📅 <strong>${dateStr}</strong>${lieu ? `<br>📍 <strong>${lieu}</strong>` : ''}</p>
       <p>Merci de vous présenter muni de votre pièce d'identité et de vos preuves de paiement.</p>`,
      { url: `${process.env.CLIENT_URL}/echeancier`, label: 'Voir mon dossier' }
    ),
  });
}

async function sendBienvenue({ to, prenom }) {
  await send({
    to,
    subject: '🎉 Bienvenue sur Péniel Immobilier !',
    html: template(
      `Bienvenue, ${prenom} !`,
      `<p>Votre compte Péniel Immobilier vient d'être créé avec succès.</p>
       <p>Vous pouvez maintenant parcourir notre catalogue, réserver un logement ou une parcelle, et suivre votre acquisition à tout moment depuis votre espace client.</p>`,
      { url: `${process.env.CLIENT_URL}/catalogue`, label: 'Découvrir le catalogue' }
    ),
  });
}

const RAPPEL_CONFIG = {
  j7: {
    subject: '📅 Rappel — Mensualité dans 7 jours',
    titre:   'Rappel de paiement dans 7 jours',
    message: (p) => `<p>Bonjour <strong>${p.prenom}</strong>,</p>
      <p>Votre mensualité n°<strong>${p.numero_mensualite || ''}</strong> de <strong>${Number(p.montant).toLocaleString('fr-FR')} $</strong> pour le logement <em>${p.logement}</em> (commande <strong>${p.numero}</strong>) arrive à échéance le <strong>${p.echeance}</strong>.</p>
      <p>Pensez à préparer votre paiement dès maintenant.</p>`,
  },
  j3: {
    subject: '⏰ Rappel — Mensualité dans 3 jours',
    titre:   'Votre mensualité est dans 3 jours',
    message: (p) => `<p>Bonjour <strong>${p.prenom}</strong>,</p>
      <p>Dans 3 jours, votre mensualité de <strong>${Number(p.montant).toLocaleString('fr-FR')} $</strong> (commande <strong>${p.numero}</strong>) sera due.</p>`,
  },
  j1_retard: {
    subject: '⚠️ Mensualité en retard — Action requise',
    titre:   'Votre mensualité est en retard',
    message: (p) => `<p>Bonjour <strong>${p.prenom}</strong>,</p>
      <p>Votre mensualité de <strong>${Number(p.montant).toLocaleString('fr-FR')} $</strong> (commande <strong>${p.numero}</strong>) était due le <strong>${p.echeance}</strong> et n'a pas encore été reçue.</p>
      <p>Veuillez régulariser votre situation dès que possible pour éviter des pénalités.</p>`,
  },
  j7_retard: {
    subject: '🚨 Retard de paiement — Risque de pénalité',
    titre:   'Avertissement : retard de paiement',
    message: (p) => `<p>Bonjour <strong>${p.prenom}</strong>,</p>
      <p>Votre mensualité de <strong>${Number(p.montant).toLocaleString('fr-FR')} $</strong> (commande <strong>${p.numero}</strong>) est en retard de 7 jours.</p>
      <p>Des <strong>pénalités de retard</strong> peuvent s'appliquer si la situation n'est pas régularisée rapidement. Contactez-nous si vous rencontrez des difficultés.</p>`,
  },
  j30_retard: {
    subject: '📋 Mise en demeure — Péniel Immobilier',
    titre:   'Mise en demeure de paiement',
    message: (p) => `<p>Bonjour <strong>${p.prenom}</strong>,</p>
      <p>Malgré nos rappels, votre mensualité de <strong>${Number(p.montant).toLocaleString('fr-FR')} $</strong> (commande <strong>${p.numero}</strong>) est en retard de <strong>30 jours</strong>.</p>
      <p>Nous vous adressons cette mise en demeure formelle. Veuillez contacter notre service client dans les plus brefs délais pour éviter la suspension de votre dossier.</p>`,
  },
  j60_suspension: {
    subject: '🔴 Dossier suspendu — Péniel Immobilier',
    titre:   'Suspension de votre dossier',
    message: (p) => `<p>Bonjour <strong>${p.prenom}</strong>,</p>
      <p>Suite à un retard de paiement de <strong>60 jours</strong>, votre dossier (commande <strong>${p.numero}</strong>) a été <strong>suspendu</strong> et transféré au service contentieux.</p>
      <p>Contactez-nous immédiatement pour trouver une solution.</p>`,
  },
};

async function sendRappelMensualite({ to, prenom, montant, numero, logement, echeance, type }) {
  const cfg = RAPPEL_CONFIG[type];
  if (!cfg) return;
  await send({
    to,
    subject: cfg.subject,
    html: template(
      cfg.titre,
      cfg.message({ prenom, montant, numero, logement, echeance }),
      { url: `${process.env.CLIENT_URL}/paiements/nouveau`, label: 'Effectuer un paiement' }
    ),
  });
}

async function sendAdminAlert({ to, sujet, corps }) {
  await send({
    to,
    subject: `[ALERTE ADMIN] ${sujet}`,
    html: template('Alerte automatique', `<p>${corps}</p>`),
  });
}

async function sendResetPassword({ to, prenom, resetUrl }) {
  await send({
    to,
    subject: '🔑 Réinitialisation de votre mot de passe — Péniel Immobilier',
    html: template(
      'Réinitialisation de votre mot de passe',
      `<p>Bonjour <strong>${prenom}</strong>,</p>
       <p>Vous avez demandé la réinitialisation de votre mot de passe. Cliquez sur le bouton ci-dessous pour choisir un nouveau mot de passe.</p>
       <p>Ce lien est valable pendant <strong>1 heure</strong>. Si vous n'avez pas fait cette demande, ignorez simplement cet email.</p>`,
      { url: resetUrl, label: '🔑 Réinitialiser mon mot de passe' }
    ),
  });
}

module.exports = {
  sendPaiementValide,
  sendStatutCommande,
  sendMessageReponse,
  sendRdvPlanifie,
  sendBienvenue,
  sendRappelMensualite,
  sendAdminAlert,
  sendResetPassword,
};
