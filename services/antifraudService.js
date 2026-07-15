/**
 * Service anti-fraude — Moteur de règles
 * Détecte les comportements suspects et génère des alertes
 */
const pool = require('../config/db');

async function ensureTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS fraud_alerts (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT,
      ip_address VARCHAR(45),
      type ENUM(
        'multi_compte','paiement_excessif','tentatives_echec',
        'ip_suspecte','vitesse_transaction','montant_anormal',
        'email_jetable','telephone_invalide','geo_anomalie'
      ) NOT NULL,
      severity ENUM('faible','moyen','eleve','critique') DEFAULT 'moyen',
      description TEXT NOT NULL,
      metadata JSON,
      statut ENUM('ouvert','examine','faux_positif','confirme','resolu') DEFAULT 'ouvert',
      traite_par INT,
      traite_at TIMESTAMP NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_user (user_id),
      INDEX idx_statut (statut),
      INDEX idx_severity (severity),
      INDEX idx_created (created_at)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_scores (
      user_id INT PRIMARY KEY,
      score_confiance INT DEFAULT 50 CHECK (score_confiance BETWEEN 0 AND 100),
      nb_paiements_confirmes INT DEFAULT 0,
      nb_paiements_rejetes INT DEFAULT 0,
      nb_alertes INT DEFAULT 0,
      verified_phone BOOLEAN DEFAULT FALSE,
      verified_kyc BOOLEAN DEFAULT FALSE,
      niveau_kyc ENUM('aucun','basique','avance','complet') DEFAULT 'aucun',
      last_activity TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ip_blacklist (
      id INT AUTO_INCREMENT PRIMARY KEY,
      ip_address VARCHAR(45) NOT NULL UNIQUE,
      raison VARCHAR(255),
      nb_violations INT DEFAULT 1,
      expires_at TIMESTAMP,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_ip (ip_address)
    )
  `);
}
ensureTables();

/* ─── Créer une alerte ─── */
async function createAlert({ userId, ip, type, severity, description, metadata }) {
  const [r] = await pool.query(
    `INSERT INTO fraud_alerts (user_id, ip_address, type, severity, description, metadata)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [userId || null, ip || null, type, severity, description, metadata ? JSON.stringify(metadata) : null]
  );
  // Dégrader le score de confiance si userId
  if (userId) {
    const penalties = { faible: -2, moyen: -5, eleve: -15, critique: -25 };
    const penalty = penalties[severity] || -5;
    await pool.query(
      `INSERT INTO user_scores (user_id, score_confiance, nb_alertes)
       VALUES (?, GREATEST(0, 50 + ?), 1)
       ON DUPLICATE KEY UPDATE
         score_confiance = GREATEST(0, score_confiance + ?),
         nb_alertes = nb_alertes + 1`,
      [userId, penalty, penalty]
    );
  }
  return r.insertId;
}

/* ─── Règle 1 : trop de tentatives de connexion échouées ─── */
async function checkLoginBrute({ ip, email }) {
  const [rows] = await pool.query(
    `SELECT COUNT(*) AS nb FROM journal_activites
     WHERE ip = ? AND action LIKE '%connexion%' AND action LIKE '%échoué%'
       AND created_at > DATE_SUB(NOW(), INTERVAL 15 MINUTE)`,
    [ip]
  );
  if (rows[0].nb >= 5) {
    await createAlert({ ip, type: 'tentatives_echec', severity: rows[0].nb >= 10 ? 'eleve' : 'moyen',
      description: `${rows[0].nb} tentatives de connexion échouées depuis IP ${ip} (email: ${email})`,
      metadata: { ip, email, nb_tentatives: rows[0].nb } });
    return { blocked: rows[0].nb >= 10, alert: true };
  }
  return { blocked: false, alert: false };
}

/* ─── Règle 2 : multi-comptes même IP ─── */
async function checkMultiCompte({ ip, email }) {
  const [rows] = await pool.query(
    `SELECT COUNT(DISTINCT u.id) AS nb
     FROM journal_activites j
     JOIN users u ON j.user_id = u.id
     WHERE j.ip = ? AND j.type = 'inscription'
       AND j.created_at > DATE_SUB(NOW(), INTERVAL 24 HOUR)`,
    [ip]
  );
  if (rows[0].nb >= 3) {
    await createAlert({ ip, type: 'multi_compte', severity: rows[0].nb >= 5 ? 'critique' : 'eleve',
      description: `${rows[0].nb} comptes créés depuis la même IP ${ip} en 24h`,
      metadata: { ip, nb_comptes: rows[0].nb } });
    return true;
  }
  return false;
}

/* ─── Règle 3 : vitesse transaction suspecte (plusieurs paiements en peu de temps) ─── */
async function checkTransactionSpeed({ userId, commandeId }) {
  const [rows] = await pool.query(
    `SELECT COUNT(*) AS nb FROM paiements
     WHERE user_id = ? AND created_at > DATE_SUB(NOW(), INTERVAL 10 MINUTE)`,
    [userId]
  );
  if (rows[0].nb >= 3) {
    await createAlert({ userId, type: 'vitesse_transaction', severity: 'eleve',
      description: `${rows[0].nb} paiements soumis en moins de 10 minutes`,
      metadata: { nb_paiements: rows[0].nb, commande_id: commandeId } });
    return true;
  }
  return false;
}

/* ─── Règle 4 : montant anormal ─── */
async function checkMontantAnormal({ userId, montant, commandeId }) {
  const amount = Number(montant);
  if (amount > 50000) {
    await createAlert({ userId, type: 'montant_anormal', severity: 'eleve',
      description: `Paiement de ${amount.toLocaleString()} $ — supérieur au seuil (50 000 $)`,
      metadata: { montant: amount, commande_id: commandeId } });
    return true;
  }
  if (amount < 1) {
    await createAlert({ userId, type: 'montant_anormal', severity: 'moyen',
      description: `Paiement de ${amount} $ — montant inférieur à 1 $`,
      metadata: { montant: amount } });
    return true;
  }
  return false;
}

/* ─── Règle 5 : paiement mobile — tentatives échouées répétées ─── */
async function checkMobilePaiementAbuse({ userId, provider, telephone }) {
  const [rows] = await pool.query(
    `SELECT COUNT(*) AS nb FROM mobile_paiements
     WHERE user_id = ? AND statut IN ('rejete','expire')
       AND created_at > DATE_SUB(NOW(), INTERVAL 1 HOUR)`,
    [userId]
  );
  if (rows[0].nb >= 5) {
    await createAlert({ userId, type: 'paiement_excessif', severity: 'eleve',
      description: `${rows[0].nb} tentatives de paiement mobile échouées en 1h via ${provider}`,
      metadata: { provider, telephone, nb_echecs: rows[0].nb } });
    return true;
  }
  return false;
}

/* ─── Score de confiance utilisateur ─── */
async function getUserScore(userId) {
  const [[score]] = await pool.query(
    'SELECT * FROM user_scores WHERE user_id = ?', [userId]
  );
  if (!score) {
    await pool.query(
      'INSERT IGNORE INTO user_scores (user_id) VALUES (?)', [userId]
    );
    return { score_confiance: 50, niveau_kyc: 'aucun', verified_phone: false, verified_kyc: false, nb_alertes: 0 };
  }
  return score;
}

async function updateScore(userId, { confirmPayment, rejectPayment } = {}) {
  if (confirmPayment) {
    await pool.query(
      `INSERT INTO user_scores (user_id, score_confiance, nb_paiements_confirmes)
       VALUES (?, LEAST(100, 52), 1)
       ON DUPLICATE KEY UPDATE
         score_confiance = LEAST(100, score_confiance + 2),
         nb_paiements_confirmes = nb_paiements_confirmes + 1`,
      [userId]
    );
  }
  if (rejectPayment) {
    await pool.query(
      `INSERT INTO user_scores (user_id, score_confiance, nb_paiements_rejetes)
       VALUES (?, GREATEST(0, 48), 1)
       ON DUPLICATE KEY UPDATE
         score_confiance = GREATEST(0, score_confiance - 3),
         nb_paiements_rejetes = nb_paiements_rejetes + 1`,
      [userId]
    );
  }
}

/* ─── Vérifier si IP blacklistée ─── */
async function isIpBlacklisted(ip) {
  const [[row]] = await pool.query(
    'SELECT id FROM ip_blacklist WHERE ip_address = ? AND (expires_at IS NULL OR expires_at > NOW())',
    [ip]
  );
  return !!row;
}

async function blacklistIp(ip, raison, hoursExpiry = 24) {
  await pool.query(
    `INSERT INTO ip_blacklist (ip_address, raison, expires_at)
     VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? HOUR))
     ON DUPLICATE KEY UPDATE raison = ?, nb_violations = nb_violations + 1,
       expires_at = DATE_ADD(NOW(), INTERVAL ? HOUR)`,
    [ip, raison, hoursExpiry, raison, hoursExpiry]
  );
}

/* ─── Règle 6 : email jetable (domaine blacklisté) ─── */
const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com','guerrillamail.com','temp-mail.org','throwam.com',
  'sharklasers.com','guerrillamailblock.com','grr.la','guerrillamail.info',
  'trashmail.com','trashmail.net','trashmail.me','yopmail.com','yopmail.fr',
  'cool.fr.nf','jetable.fr.nf','nospam.ze.tc','nomail.xl.cx','mega.zik.dj',
  'speed.1s.fr','courriel.fr.nf','moncourrier.fr.nf','monemail.fr.nf',
  'monmail.fr.nf','spam4.me','spamgourmet.com','spamgourmet.net',
  'spamgourmet.org','maildrop.cc','dispostable.com','fakeinbox.com',
  'mailnull.com','spamthisplease.com','spamoff.de',
]);

async function checkEmailJetable({ userId, email, ip }) {
  if (!email || !email.includes('@')) return false;
  const domain = email.split('@')[1]?.toLowerCase();
  if (!domain) return false;

  if (DISPOSABLE_DOMAINS.has(domain)) {
    await createAlert({
      userId, ip, type: 'email_jetable', severity: 'eleve',
      description: `Inscription avec un email jetable : ${email} (domaine : ${domain})`,
      metadata: { email, domain },
    });
    return true;
  }
  return false;
}

/* ─── Règle 7 : géo-anomalie (IP hors pays habituels) ─── */
const ALLOWED_COUNTRIES = new Set(['CD','CG','AO','ZM','ZW','RW','BI','UG','KE','TZ','FR','BE','CH']);

async function checkGeoAnomalie({ userId, ip }) {
  if (!ip || ip === '127.0.0.1' || ip === '::1' || ip.startsWith('192.168.') || ip.startsWith('10.')) {
    return false; // IP locale → skip
  }

  try {
    const https = require('https');
    const data = await new Promise((resolve, reject) => {
      const req = https.get(
        `https://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,country,countryCode,proxy,hosting`,
        { timeout: 3000 },
        (res) => {
          let body = '';
          res.on('data', c => body += c);
          res.on('end', () => {
            try { resolve(JSON.parse(body)); } catch { resolve(null); }
          });
        }
      );
      req.on('error', reject);
      req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    });

    if (!data || data.status !== 'success') return false;

    const alerts = [];

    if (data.proxy || data.hosting) {
      alerts.push({
        type: 'ip_suspecte', severity: 'moyen',
        description: `Connexion via proxy/VPN/hébergeur : ${ip} (${data.country})`,
        metadata: { ip, country: data.countryCode, proxy: data.proxy, hosting: data.hosting },
      });
    }

    if (!ALLOWED_COUNTRIES.has(data.countryCode)) {
      alerts.push({
        type: 'geo_anomalie', severity: 'eleve',
        description: `Connexion depuis un pays non habituel : ${data.country} (${data.countryCode}) — IP ${ip}`,
        metadata: { ip, country: data.countryCode, countryName: data.country },
      });
    }

    for (const a of alerts) {
      await createAlert({ userId, ip, ...a });
    }

    return alerts.length > 0;
  } catch {
    return false; // ne pas bloquer si l'API géo est indisponible
  }
}

module.exports = {
  createAlert, getUserScore, updateScore, isIpBlacklisted, blacklistIp,
  checkLoginBrute, checkMultiCompte, checkTransactionSpeed,
  checkMontantAnormal, checkMobilePaiementAbuse,
  checkEmailJetable, checkGeoAnomalie,
};
