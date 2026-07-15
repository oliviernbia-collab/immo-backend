/**
 * OTP SMS — Vérification téléphone
 * Provider : Africa's Talking (RDC) / Twilio / Mock
 * Configurer AFRICASTALKING_KEY dans .env pour activer le vrai SMS
 */
const pool = require('../config/db');
const crypto = require('crypto');

async function ensureTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS otp_codes (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT,
      telephone VARCHAR(25) NOT NULL,
      code VARCHAR(6) NOT NULL,
      type ENUM('inscription','paiement','kyc','login') DEFAULT 'inscription',
      used BOOLEAN DEFAULT FALSE,
      attempts INT DEFAULT 0,
      expires_at TIMESTAMP NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_tel_code (telephone, code),
      INDEX idx_user (user_id)
    )
  `);
}
ensureTable();

/* Générer un code OTP à 6 chiffres */
function generateCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

/* Envoyer SMS (mock ou Africa's Talking) */
async function sendSMS(telephone, message) {
  if (process.env.AFRICASTALKING_KEY && process.env.AFRICASTALKING_KEY !== 'YOUR_KEY') {
    const AfricasTalking = require('africastalking');
    const at = AfricasTalking({ apiKey: process.env.AFRICASTALKING_KEY, username: process.env.AFRICASTALKING_USERNAME || 'sandbox' });
    await at.SMS.send({ to: [telephone], message, from: 'PENIELIMMO' });
  } else {
    // Mode démo — log console + retourne le code pour tests
    console.log(`[OTP SMS MOCK] To: ${telephone} | Message: ${message}`);
  }
}

/* POST /api/otp/envoyer */
const envoyer = async (req, res) => {
  try {
    const { telephone, type = 'inscription' } = req.body;
    if (!telephone) return res.status(400).json({ message: 'Numéro de téléphone requis.' });

    // Limiter : 3 OTP par 15 min pour le même numéro
    const [recent] = await pool.query(
      'SELECT COUNT(*) AS nb FROM otp_codes WHERE telephone = ? AND created_at > DATE_SUB(NOW(), INTERVAL 15 MINUTE)',
      [telephone]
    );
    if (recent[0].nb >= 3) {
      return res.status(429).json({ message: 'Trop de codes envoyés. Attendez 15 minutes.' });
    }

    const code = generateCode();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 min
    const userId = req.user?.id || null;

    // Invalider les anciens OTP pour ce numéro
    await pool.query('UPDATE otp_codes SET used = TRUE WHERE telephone = ? AND type = ? AND used = FALSE', [telephone, type]);

    await pool.query(
      'INSERT INTO otp_codes (user_id, telephone, code, type, expires_at) VALUES (?, ?, ?, ?, ?)',
      [userId, telephone, code, type, expiresAt]
    );

    await sendSMS(telephone, `[Péniel Immobilier] Votre code de vérification : ${code}. Valable 5 minutes.`);

    // En mode démo, renvoyer le code dans la réponse (à retirer en prod)
    const isDev = !process.env.AFRICASTALKING_KEY || process.env.AFRICASTALKING_KEY === 'YOUR_KEY';
    res.json({
      message: `Code envoyé au ${telephone}.`,
      ...(isDev && { demo_code: code, note: 'Mode démo — code inclus dans la réponse' }),
    });
  } catch (err) {
    console.error('envoyer OTP:', err);
    res.status(500).json({ message: 'Erreur lors de l\'envoi du SMS.' });
  }
};

/* POST /api/otp/verifier */
const verifier = async (req, res) => {
  try {
    const { telephone, code, type = 'inscription' } = req.body;
    if (!telephone || !code) return res.status(400).json({ message: 'Téléphone et code requis.' });

    const [[otp]] = await pool.query(
      `SELECT * FROM otp_codes
       WHERE telephone = ? AND code = ? AND type = ? AND used = FALSE AND expires_at > NOW()
       ORDER BY created_at DESC LIMIT 1`,
      [telephone, code, type]
    );

    if (!otp) {
      // Incrémenter les tentatives
      await pool.query(
        'UPDATE otp_codes SET attempts = attempts + 1 WHERE telephone = ? AND type = ? AND used = FALSE',
        [telephone, type]
      );
      return res.status(400).json({ message: 'Code invalide ou expiré.' });
    }

    // Marquer comme utilisé
    await pool.query('UPDATE otp_codes SET used = TRUE WHERE id = ?', [otp.id]);

    // Marquer le téléphone comme vérifié dans user_scores
    if (req.user?.id || otp.user_id) {
      const uid = req.user?.id || otp.user_id;
      await pool.query(
        `INSERT INTO user_scores (user_id, score_confiance, verified_phone)
         VALUES (?, LEAST(100, 55), TRUE)
         ON DUPLICATE KEY UPDATE
           verified_phone = TRUE,
           score_confiance = LEAST(100, score_confiance + 5)`,
        [uid]
      );
      // Marquer le téléphone dans users
      await pool.query('UPDATE users SET telephone = ? WHERE id = ?', [telephone, uid]);
    }

    res.json({ message: 'Téléphone vérifié avec succès !', verified: true });
  } catch (err) {
    console.error('verifier OTP:', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

/* GET /api/otp/statut — statut vérification du téléphone de l'utilisateur */
const statut = async (req, res) => {
  try {
    const [[score]] = await pool.query('SELECT verified_phone FROM user_scores WHERE user_id = ?', [req.user.id]);
    res.json({ verified_phone: score?.verified_phone || false });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

module.exports = { envoyer, verifier, statut };
