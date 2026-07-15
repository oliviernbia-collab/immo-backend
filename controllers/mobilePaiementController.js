/**
 * Paiements Mobile Money RDC
 * Providers : Orange Money, Airtel Money, M-Pesa (Vodacom)
 *
 * Production :
 * - Orange Money RDC : api.orange.com/orange-money-webpay/rdc
 * - Airtel Money     : developer.airtel.africa
 * - M-Pesa Vodacom   : openapi.vodacom.cd
 *
 * Chaque webhook entrant est vérifié par signature HMAC-SHA256 avec la clé
 * WEBHOOK_SECRET définie dans .env (même secret communiqué au provider).
 */
const crypto  = require('crypto');
const pool    = require('../config/db');
const { v4: uuidv4 } = require('uuid');
const { createNotification } = require('./notificationController');
const emailService = require('../utils/emailService');

/* ── Vérification signature HMAC des webhooks entrants ── */
function verifyWebhookSignature(req) {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret) return true; // En dev sans clé configurée → laisser passer

  const signature = req.headers['x-webhook-signature'] || req.headers['x-orange-signature'] || req.headers['x-airtel-signature'];
  if (!signature) return false;

  const payload = JSON.stringify(req.body);
  const expected = `sha256=${crypto.createHmac('sha256', secret).update(payload).digest('hex')}`;

  try {
    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  } catch {
    return false;
  }
}

async function ensureTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS mobile_paiements (
      id INT AUTO_INCREMENT PRIMARY KEY,
      uuid VARCHAR(36) NOT NULL UNIQUE,
      commande_id INT NOT NULL,
      user_id INT NOT NULL,
      provider ENUM('orange_money','airtel_money','mpesa') NOT NULL,
      telephone VARCHAR(20) NOT NULL,
      montant DECIMAL(15,2) NOT NULL,
      devise VARCHAR(5) DEFAULT 'USD',
      statut ENUM('initie','en_attente','confirme','rejete','expire') DEFAULT 'initie',
      transaction_id VARCHAR(100),
      provider_ref VARCHAR(100),
      escrow_ref VARCHAR(100),
      type_paiement ENUM('apport','mensualite','frais_dossier') DEFAULT 'apport',
      metadata JSON,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      FOREIGN KEY (commande_id) REFERENCES commandes(id),
      FOREIGN KEY (user_id)     REFERENCES users(id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS escrow_accounts (
      id INT AUTO_INCREMENT PRIMARY KEY,
      commande_id INT NOT NULL UNIQUE,
      montant_total DECIMAL(15,2) NOT NULL,
      montant_verse DECIMAL(15,2) DEFAULT 0,
      statut ENUM('ouvert','partiel','complet','libere','rembourse') DEFAULT 'ouvert',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      FOREIGN KEY (commande_id) REFERENCES commandes(id)
    )
  `);
}
ensureTables();

/* ── Simulation providers (remplacer par vraies API en prod) ── */
async function initiateOrangeMoney({ telephone, montant, reference }) {
  await new Promise(r => setTimeout(r, 500)); // simule latence réseau
  return {
    success:        true,
    transaction_id: `OM-${Date.now()}-${Math.floor(Math.random() * 9999)}`,
    provider_ref:   `OM-REF-${uuidv4().slice(0, 8).toUpperCase()}`,
    message:        `Un push USSD a été envoyé au ${telephone}. Veuillez confirmer sur votre téléphone.`,
    expires_in:     180, // 3 minutes
  };
}

async function initiateAirtelMoney({ telephone, montant, reference }) {
  await new Promise(r => setTimeout(r, 400));
  return {
    success:        true,
    transaction_id: `AM-${Date.now()}-${Math.floor(Math.random() * 9999)}`,
    provider_ref:   `AM-REF-${uuidv4().slice(0, 8).toUpperCase()}`,
    message:        `Requête envoyée à Airtel Money pour le ${telephone}. Confirmez avec votre PIN.`,
    expires_in:     180,
  };
}

async function initiateMPesa({ telephone, montant, reference }) {
  await new Promise(r => setTimeout(r, 600));
  return {
    success:        true,
    transaction_id: `MP-${Date.now()}-${Math.floor(Math.random() * 9999)}`,
    provider_ref:   `MP-REF-${uuidv4().slice(0, 8).toUpperCase()}`,
    message:        `M-Pesa STK Push envoyé au ${telephone}. Entrez votre PIN M-Pesa.`,
    expires_in:     180,
  };
}

const PROVIDERS = {
  orange_money: initiateOrangeMoney,
  airtel_money: initiateAirtelMoney,
  mpesa:        initiateMPesa,
};

/* POST /api/paiements-mobile/initier — client initie un paiement mobile */
const initier = async (req, res) => {
  try {
    const { commande_id, provider, telephone, montant, type_paiement } = req.body;
    const user_id = req.user.id;

    if (!['orange_money', 'airtel_money', 'mpesa'].includes(provider)) {
      return res.status(400).json({ message: 'Provider non supporté.' });
    }
    if (!telephone || !montant || !commande_id) {
      return res.status(400).json({ message: 'Champs obligatoires manquants.' });
    }

    const [[commande]] = await pool.query(
      'SELECT id, numero_commande, montant_total FROM commandes WHERE id = ? AND user_id = ?',
      [commande_id, user_id]
    );
    if (!commande) return res.status(404).json({ message: 'Commande introuvable.' });

    const reference = `PEN-${commande.numero_commande}-${Date.now()}`;

    // Appel provider
    const fn = PROVIDERS[provider];
    const result = await fn({ telephone, montant: Number(montant), reference });

    if (!result.success) {
      return res.status(502).json({ message: 'Erreur provider mobile money.' });
    }

    const uuid = uuidv4();
    await pool.query(
      `INSERT INTO mobile_paiements
         (uuid, commande_id, user_id, provider, telephone, montant, statut, transaction_id, provider_ref, escrow_ref, type_paiement)
       VALUES (?, ?, ?, ?, ?, ?, 'en_attente', ?, ?, ?, ?)`,
      [uuid, commande_id, user_id, provider, telephone, montant,
       result.transaction_id, result.provider_ref, `ESC-${reference}`, type_paiement || 'apport']
    );

    // Créer/mettre à jour compte escrow
    await pool.query(`
      INSERT INTO escrow_accounts (commande_id, montant_total, montant_verse)
      VALUES (?, ?, 0)
      ON DUPLICATE KEY UPDATE montant_total = VALUES(montant_total)
    `, [commande_id, commande.montant_total]);

    res.status(201).json({
      message: result.message,
      transaction_id: result.transaction_id,
      uuid,
      expires_in: result.expires_in,
    });
  } catch (err) {
    console.error('initier paiement mobile:', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* POST /api/paiements-mobile/confirmer — webhook provider ou confirmation manuelle */
const confirmer = async (req, res) => {
  try {
    // Vérifier la signature HMAC si un secret est configuré
    if (!verifyWebhookSignature(req)) {
      return res.status(401).json({ message: 'Signature webhook invalide.' });
    }

    const { transaction_id, statut } = req.body; // statut: 'confirme' | 'rejete'
    if (!['confirme', 'rejete'].includes(statut)) {
      return res.status(400).json({ message: 'Statut invalide.' });
    }

    const [[mp]] = await pool.query(
      'SELECT * FROM mobile_paiements WHERE transaction_id = ?',
      [transaction_id]
    );
    if (!mp) return res.status(404).json({ message: 'Transaction introuvable.' });
    if (mp.statut !== 'en_attente') {
      return res.status(409).json({ message: `Transaction déjà ${mp.statut}.` });
    }

    await pool.query(
      'UPDATE mobile_paiements SET statut = ? WHERE transaction_id = ?',
      [statut, transaction_id]
    );

    if (statut === 'confirme') {
      // Mettre à jour escrow + commande
      await pool.query(
        'UPDATE escrow_accounts SET montant_verse = montant_verse + ?, statut = IF(montant_verse + ? >= montant_total, "complet", "partiel") WHERE commande_id = ?',
        [mp.montant, mp.montant, mp.commande_id]
      );
      await pool.query(
        'UPDATE commandes SET montant_paye = montant_paye + ?, statut = IF(statut = "en_attente", "paiement_recu", statut) WHERE id = ?',
        [mp.montant, mp.commande_id]
      );

      // Créer paiement confirmé dans la table principale
      await pool.query(
        `INSERT INTO paiements (uuid, commande_id, user_id, montant, methode, statut, reference_externe, type_paiement, notes)
         VALUES (?, ?, ?, ?, ?, 'confirme', ?, ?, ?)`,
        [uuidv4(), mp.commande_id, mp.user_id, mp.montant,
         mp.provider, mp.transaction_id, mp.type_paiement,
         `Paiement ${mp.provider.replace(/_/g, ' ')} via mobile money`]
      );

      await createNotification(mp.user_id, 'Paiement mobile confirmé',
        `Votre paiement de ${Number(mp.montant).toLocaleString()} $ via ${mp.provider.replace(/_/g, ' ')} a été confirmé et versé en escrow.`,
        'succes', '/paiements');

      const [[u]] = await pool.query('SELECT prenom, email FROM users WHERE id = ?', [mp.user_id]);
      const [[c]] = await pool.query('SELECT numero_commande FROM commandes WHERE id = ?', [mp.commande_id]);
      if (u && c) {
        await emailService.sendPaiementValide({ to: u.email, prenom: u.prenom, numero: c.numero_commande, montant: mp.montant, statut: 'confirme' });
      }
    } else {
      await createNotification(mp.user_id, 'Paiement mobile rejeté',
        `Votre tentative de paiement de ${Number(mp.montant).toLocaleString()} $ via ${mp.provider} a échoué. Réessayez.`,
        'erreur', '/paiements');
    }

    res.json({ message: `Paiement ${statut}.` });
  } catch (err) {
    console.error('confirmer paiement mobile:', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* GET /api/paiements-mobile/mes-paiements */
const getMine = async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT mp.*, c.numero_commande, l.nom AS logement_nom
       FROM mobile_paiements mp
       JOIN commandes c ON mp.commande_id = c.id
       JOIN logements l ON c.logement_id = l.id
       WHERE mp.user_id = ?
       ORDER BY mp.created_at DESC`,
      [req.user.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* GET /api/paiements-mobile/escrow/:commandeId */
const getEscrow = async (req, res) => {
  try {
    const [[ea]] = await pool.query(
      'SELECT * FROM escrow_accounts WHERE commande_id = ?',
      [req.params.commandeId]
    );
    if (!ea) return res.status(404).json({ message: 'Aucun compte escrow pour cette commande.' });
    res.json(ea);
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* GET /api/paiements-mobile/statut/:uuid — polling statut par le frontend */
const getStatut = async (req, res) => {
  try {
    const [[mp]] = await pool.query(
      `SELECT mp.uuid, mp.statut, mp.montant, mp.provider, mp.transaction_id, mp.updated_at,
              c.numero_commande
       FROM mobile_paiements mp
       JOIN commandes c ON mp.commande_id = c.id
       WHERE mp.uuid = ? AND mp.user_id = ?`,
      [req.params.uuid, req.user.id]
    );
    if (!mp) return res.status(404).json({ message: 'Transaction introuvable.' });
    res.json(mp);
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* POST /api/paiements-mobile/expire — expirer les transactions en attente > 3 min (cron interne) */
const expireAnciennes = async () => {
  try {
    const [r] = await pool.query(
      `UPDATE mobile_paiements SET statut = 'expire'
       WHERE statut = 'en_attente'
         AND created_at < DATE_SUB(NOW(), INTERVAL 10 MINUTE)`
    );
    if (r.affectedRows > 0) {
      console.log(`[mobile] ${r.affectedRows} transaction(s) mobile expirée(s).`);
    }
  } catch (err) {
    console.error('[mobile] expire error:', err.message);
  }
};

// Lancer l'expiration toutes les 5 minutes
const cron = require('node-cron');
cron.schedule('*/5 * * * *', expireAnciennes);

module.exports = { initier, confirmer, getMine, getEscrow, getStatut };
