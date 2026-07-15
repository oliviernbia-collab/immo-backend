/**
 * Cron job — Nettoyage des clients inactifs
 *
 * Règles :
 *   J+53 : Email d'avertissement (7 jours avant suppression)
 *   J+60 : Suppression du compte + alerte admin
 *
 * Un client est considéré "inactif" s'il n'a créé aucune commande depuis son inscription.
 */

const cron = require('node-cron');
const pool = require('../config/db');
const email = require('../utils/emailService');

async function runNettoyageInactifs() {
  try {
    const now = new Date();

    /* ── 1. Avertissement J+53 (7 jours avant suppression) ── */
    const [avertis] = await pool.query(`
      SELECT u.id, u.prenom, u.email, u.created_at
      FROM users u
      WHERE u.role = 'client'
        AND u.statut = 'actif'
        AND DATEDIFF(NOW(), u.created_at) = 53
        AND NOT EXISTS (
          SELECT 1 FROM commandes c WHERE c.user_id = u.id
        )
    `);

    for (const user of avertis) {
      try {
        await email.sendAdminAlert({
          to: user.email,
          sujet: 'Votre compte Péniel Immobilier sera supprimé dans 7 jours',
          corps: `Bonjour <strong>${user.prenom}</strong>,<br><br>
            Votre compte sur Péniel Immobilier est inactif depuis plus de 53 jours.<br>
            Si aucune action n'est effectuée dans les <strong>7 jours</strong> à venir, votre compte sera automatiquement supprimé.<br><br>
            Pour conserver votre compte, connectez-vous et commencez votre démarche d'acquisition.<br><br>
            L'équipe Péniel Immobilier.`,
        });
      } catch (e) {
        console.error(`[CLEANUP] Erreur email avertissement ${user.email}:`, e.message);
      }
    }

    /* ── 2. Suppression J+60 ── */
    const [aSupprimer] = await pool.query(`
      SELECT u.id, u.prenom, u.email, u.created_at
      FROM users u
      WHERE u.role = 'client'
        AND DATEDIFF(NOW(), u.created_at) >= 60
        AND NOT EXISTS (
          SELECT 1 FROM commandes c WHERE c.user_id = u.id
        )
    `);

    if (aSupprimer.length > 0) {
      const ids = aSupprimer.map(u => u.id);

      await pool.query(`DELETE FROM users WHERE id IN (?)`, [ids]);

      /* Alerte admin */
      const [[admin]] = await pool.query(`SELECT email FROM users WHERE role = 'admin' LIMIT 1`);
      if (admin) {
        const liste = aSupprimer
          .map(u => `• ${u.prenom} (${u.email}) — inscrit le ${new Date(u.created_at).toLocaleDateString('fr-FR')}`)
          .join('<br>');
        await email.sendAdminAlert({
          to: admin.email,
          sujet: `Nettoyage automatique — ${aSupprimer.length} compte(s) supprimé(s)`,
          corps: `${aSupprimer.length} client(s) inactif(s) (aucune commande après 60 jours) ont été supprimés :<br><br>${liste}`,
        });
      }
    }

    console.log(
      `[CRON nettoyage] ${now.toISOString()} — ${avertis.length} avertissement(s) envoyé(s), ${aSupprimer.length} compte(s) supprimé(s).`
    );
  } catch (err) {
    console.error('[CRON nettoyage] Erreur :', err.message);
  }
}

function startCronNettoyage() {
  cron.schedule('0 3 * * *', runNettoyageInactifs, { timezone: 'Africa/Kinshasa' });
  console.log('[CRON] Nettoyage inactifs planifié — chaque jour à 03:00 (Kinshasa)');
}

module.exports = { startCronNettoyage, runNettoyageInactifs };
