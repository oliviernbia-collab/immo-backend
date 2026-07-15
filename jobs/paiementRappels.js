/**
 * Cron job — Rappels automatiques mensualités
 * Calcul dynamique depuis commandes + paiements (pas de table mensualites séparée)
 *
 * Délais :
 *   J-7 avant échéance : Email + notif
 *   J-3 avant échéance : Notif
 *   J+1 après échéance : Email + notif (1er rappel retard)
 *   J+7 après échéance : Email + notif (avertissement pénalité)
 *   J+30 après échéance : Email + alerte admin (mise en demeure)
 *   J+60 après échéance : Suspension dossier + email + alerte admin
 */

const cron = require('node-cron');
const pool = require('../config/db');
const email = require('../utils/emailService');
const { createNotification } = require('../controllers/notificationController');
const { createAlert } = require('../services/antifraudService');

async function ensureRappelsTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rappels_envoyes (
      id INT AUTO_INCREMENT PRIMARY KEY,
      commande_id INT NOT NULL,
      mois_numero INT NOT NULL,
      type_rappel ENUM('j7','j3','j1_retard','j7_retard','j30_retard','j60_suspension') NOT NULL,
      envoye_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY unique_rappel (commande_id, mois_numero, type_rappel),
      FOREIGN KEY (commande_id) REFERENCES commandes(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
}

function diffJours(dateEcheance) {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const ech = new Date(dateEcheance);
  ech.setHours(0, 0, 0, 0);
  return Math.round((now - ech) / (1000 * 60 * 60 * 24));
}

async function hasRappel(commandeId, moisNumero, typeRappel) {
  const [[r]] = await pool.query(
    'SELECT id FROM rappels_envoyes WHERE commande_id = ? AND mois_numero = ? AND type_rappel = ?',
    [commandeId, moisNumero, typeRappel]
  );
  return !!r;
}

async function marquerRappel(commandeId, moisNumero, typeRappel) {
  await pool.query(
    'INSERT IGNORE INTO rappels_envoyes (commande_id, mois_numero, type_rappel) VALUES (?,?,?)',
    [commandeId, moisNumero, typeRappel]
  );
}

async function runRappels() {
  await ensureRappelsTable();

  try {
    // Toutes les commandes actives avec infos logement + client
    const [commandes] = await pool.query(`
      SELECT c.id, c.numero_commande, c.user_id, c.created_at, c.montant_total, c.statut,
             l.mensualite, l.cle_validation, l.duree_paiement, l.nom AS logement_nom,
             u.prenom, u.email AS user_email, u.telephone
      FROM commandes c
      JOIN logements l ON c.logement_id = l.id
      JOIN users u     ON c.user_id = u.id
      WHERE c.statut NOT IN ('rejete','livre','annule')
    `);

    let verifCount = 0;

    for (const cmd of commandes) {
      const duree      = Number(cmd.duree_paiement) || 240;
      const mensualite = Number(cmd.mensualite);
      const debut      = new Date(cmd.created_at);

      // Nombre de mensualités déjà payées
      const [[{ nb_payes }]] = await pool.query(
        `SELECT COUNT(*) AS nb_payes FROM paiements
         WHERE commande_id = ? AND type_paiement = 'mensualite' AND statut = 'confirme'`,
        [cmd.id]
      );
      const moisPayes = Number(nb_payes);

      // Examiner les 3 prochains mois + les mois en retard éventuels (max 6 mois en arrière)
      const today = new Date();
      for (let i = 1; i <= duree; i++) {
        const echeance = new Date(debut);
        echeance.setMonth(echeance.getMonth() + i);
        const diff = diffJours(echeance);

        // Hors fenêtre d'intérêt : passer
        if (diff < -7 || diff > 60) continue;

        // Déjà payée : skip
        if (i <= moisPayes) continue;

        verifCount++;

        // ── AVANT ÉCHÉANCE ──────────────────────────────────────
        if (diff === -7 && !await hasRappel(cmd.id, i, 'j7')) {
          await email.sendRappelMensualite({
            to: cmd.user_email, prenom: cmd.prenom,
            montant: mensualite, numero: cmd.numero_commande,
            logement: cmd.logement_nom, echeance: echeance.toISOString().slice(0, 10),
            type: 'j7',
          });
          await createNotification(cmd.user_id,
            'Rappel mensualité dans 7 jours',
            `Votre mensualité n°${i} de ${mensualite.toFixed(2)} $ est due le ${echeance.toISOString().slice(0, 10)}.`,
            'alerte', '/echeancier'
          );
          await marquerRappel(cmd.id, i, 'j7');
        }

        if (diff === -3 && !await hasRappel(cmd.id, i, 'j3')) {
          await createNotification(cmd.user_id,
            'Rappel mensualité dans 3 jours',
            `Votre mensualité n°${i} de ${mensualite.toFixed(2)} $ est due le ${echeance.toISOString().slice(0, 10)}.`,
            'alerte', '/echeancier'
          );
          await marquerRappel(cmd.id, i, 'j3');
        }

        // ── APRÈS ÉCHÉANCE ──────────────────────────────────────
        if (diff < 0) continue;

        if (diff === 1 && !await hasRappel(cmd.id, i, 'j1_retard')) {
          await email.sendRappelMensualite({
            to: cmd.user_email, prenom: cmd.prenom,
            montant: mensualite, numero: cmd.numero_commande,
            logement: cmd.logement_nom, echeance: echeance.toISOString().slice(0, 10),
            type: 'j1_retard',
          });
          await createNotification(cmd.user_id,
            'Mensualité en retard',
            `Votre mensualité n°${i} de ${mensualite.toFixed(2)} $ était due le ${echeance.toISOString().slice(0, 10)}. Veuillez régulariser.`,
            'erreur', '/paiements/nouveau'
          );
          await marquerRappel(cmd.id, i, 'j1_retard');
        }

        if (diff === 7 && !await hasRappel(cmd.id, i, 'j7_retard')) {
          await email.sendRappelMensualite({
            to: cmd.user_email, prenom: cmd.prenom,
            montant: mensualite, numero: cmd.numero_commande,
            logement: cmd.logement_nom, echeance: echeance.toISOString().slice(0, 10),
            type: 'j7_retard',
          });
          await createNotification(cmd.user_id,
            'Avertissement — retard de paiement',
            `Mensualité n°${i} en retard de 7 jours. Des pénalités peuvent s\'appliquer.`,
            'erreur', '/paiements/nouveau'
          );
          await marquerRappel(cmd.id, i, 'j7_retard');
        }

        if (diff === 30 && !await hasRappel(cmd.id, i, 'j30_retard')) {
          await email.sendRappelMensualite({
            to: cmd.user_email, prenom: cmd.prenom,
            montant: mensualite, numero: cmd.numero_commande,
            logement: cmd.logement_nom, echeance: echeance.toISOString().slice(0, 10),
            type: 'j30_retard',
          });
          const [[admin]] = await pool.query('SELECT email FROM users WHERE role = "admin" LIMIT 1');
          if (admin) {
            await email.sendAdminAlert({
              to: admin.email,
              sujet: `Retard 30j — ${cmd.numero_commande}`,
              corps: `Le client ${cmd.prenom} (commande ${cmd.numero_commande}) est en retard de 30 jours sur la mensualité n°${i} de ${mensualite} $.`,
            });
          }
          await marquerRappel(cmd.id, i, 'j30_retard');
        }

        if (diff === 60 && !await hasRappel(cmd.id, i, 'j60_suspension')) {
          await pool.query(
            'UPDATE commandes SET statut = "en_attente", notes = ? WHERE id = ?',
            [`Dossier suspendu — retard de paiement > 60 jours (mensualité n°${i})`, cmd.id]
          );
          await email.sendRappelMensualite({
            to: cmd.user_email, prenom: cmd.prenom,
            montant: mensualite, numero: cmd.numero_commande,
            logement: cmd.logement_nom, echeance: echeance.toISOString().slice(0, 10),
            type: 'j60_suspension',
          });
          await createNotification(cmd.user_id,
            'Dossier suspendu',
            `Votre dossier ${cmd.numero_commande} a été suspendu suite à un retard de paiement supérieur à 60 jours.`,
            'erreur', '/messages'
          );
          const [[admin]] = await pool.query('SELECT email FROM users WHERE role = "admin" LIMIT 1');
          if (admin) {
            await email.sendAdminAlert({
              to: admin.email,
              sujet: `SUSPENSION — ${cmd.numero_commande}`,
              corps: `Dossier ${cmd.numero_commande} (${cmd.prenom}) suspendu automatiquement. Retard 60j mensualité n°${i}.`,
            });
          }
          await createAlert({
            userId: cmd.user_id, type: 'paiement_excessif', severity: 'critique',
            description: `Dossier ${cmd.numero_commande} suspendu — 60 jours de retard sur mensualité n°${i}`,
            metadata: { commande_id: cmd.id, mois: i },
          });
          await marquerRappel(cmd.id, i, 'j60_suspension');
          break; // une seule suspension par commande suffit
        }
      }
    }

    console.log(`[CRON rappels] ${new Date().toISOString()} — ${commandes.length} commandes, ${verifCount} mensualités vérifiées.`);
  } catch (err) {
    console.error('[CRON rappels] Erreur :', err.message);
  }
}

function startCronRappels() {
  cron.schedule('0 8 * * *', runRappels, { timezone: 'Africa/Kinshasa' });
  console.log('[CRON] Rappels mensualités planifiés — chaque jour à 08:00 (Kinshasa)');
}

module.exports = { startCronRappels, runRappels };
