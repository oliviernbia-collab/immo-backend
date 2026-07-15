const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/db');
const { logActivity } = require('../utils/activityLogger');
const emailService = require('../utils/emailService');
const antifraud = require('../services/antifraudService');
require('dotenv').config();

// Ajoute les colonnes manquantes si elles n'existent pas encore
async function ensureUserColumns() {
  try {
    await pool.query('ALTER TABLE users ADD COLUMN login_attempts INT DEFAULT 0');
  } catch (_) {}
  try {
    await pool.query('ALTER TABLE users ADD COLUMN locked_until DATETIME NULL');
  } catch (_) {}
  try {
    await pool.query('ALTER TABLE users ADD COLUMN reset_token VARCHAR(255) NULL');
  } catch (_) {}
  try {
    await pool.query('ALTER TABLE users ADD COLUMN reset_token_expires DATETIME NULL');
  } catch (_) {}
}
ensureUserColumns();

const register = async (req, res) => {
  try {
    const { nom, prenom, email, telephone, password, adresse, nationalite } = req.body;
    const ip = req.ip;

    // Anti-fraude : email jetable, multi-compte, géo
    await antifraud.checkEmailJetable({ ip, email });
    await antifraud.checkMultiCompte({ ip, email });
    antifraud.checkGeoAnomalie({ ip }).catch(() => {}); // async fire-and-forget

    const [existing] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
    if (existing.length > 0) {
      return res.status(409).json({ message: 'Cet email est déjà utilisé.' });
    }

    const hash = await bcrypt.hash(password, 12);
    const id = uuidv4();

    await pool.query(
      'INSERT INTO users (uuid, nom, prenom, email, telephone, password_hash, adresse, nationalite) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [id, nom, prenom, email, telephone, hash, adresse, nationalite]
    );

    const [user] = await pool.query('SELECT id, uuid, nom, prenom, email, role, statut FROM users WHERE email = ?', [email]);

    const token = jwt.sign(
      { id: user[0].id, uuid: user[0].uuid, email: user[0].email, role: user[0].role },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN }
    );

    logActivity({ userId: user[0].id, userName: `${user[0].prenom} ${user[0].nom}`, userRole: user[0].role, action: `Inscription de ${user[0].prenom} ${user[0].nom}`, type: 'inscription', ip: req.ip });
    emailService.sendBienvenue({ to: user[0].email, prenom: user[0].prenom }).catch(() => {});
    res.status(201).json({ message: 'Inscription réussie.', token, user: user[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_MIN  = 30; // minutes

const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    const [rows] = await pool.query('SELECT * FROM users WHERE email = ?', [email]);
    if (rows.length === 0) {
      return res.status(401).json({ message: 'Email ou mot de passe incorrect.' });
    }

    const user = rows[0];

    // Vérifier si le compte est verrouillé (CDC §9.1)
    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      const remaining = Math.ceil((new Date(user.locked_until) - new Date()) / 60000);
      return res.status(403).json({
        message: `Compte temporairement verrouillé. Réessayez dans ${remaining} minute(s).`,
      });
    }

    if (user.statut !== 'actif') {
      return res.status(403).json({ message: 'Compte suspendu ou inactif.' });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      const newAttempts = (user.login_attempts || 0) + 1;
      if (newAttempts >= MAX_LOGIN_ATTEMPTS) {
        const lockedUntil = new Date(Date.now() + LOCK_DURATION_MIN * 60 * 1000);
        await pool.query(
          'UPDATE users SET login_attempts = ?, locked_until = ? WHERE id = ?',
          [newAttempts, lockedUntil, user.id]
        );
        logActivity({ userId: user.id, userName: email, userRole: 'client', action: `Compte verrouillé après ${newAttempts} tentatives échouées`, type: 'connexion', ip: req.ip });
        return res.status(403).json({
          message: `Compte verrouillé après ${MAX_LOGIN_ATTEMPTS} tentatives. Réessayez dans ${LOCK_DURATION_MIN} minutes.`,
        });
      }
      await pool.query('UPDATE users SET login_attempts = ? WHERE id = ?', [newAttempts, user.id]);
      return res.status(401).json({
        message: `Email ou mot de passe incorrect. (${newAttempts}/${MAX_LOGIN_ATTEMPTS} tentatives)`,
      });
    }

    // Connexion réussie — réinitialiser les tentatives
    await pool.query('UPDATE users SET login_attempts = 0, locked_until = NULL WHERE id = ?', [user.id]);

    const token = jwt.sign(
      { id: user.id, uuid: user.uuid, email: user.email, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN }
    );

    const { password_hash, login_attempts, locked_until, ...safeUser } = user;
    logActivity({ userId: user.id, userName: `${user.prenom} ${user.nom}`, userRole: user.role, action: `Connexion de ${user.prenom} ${user.nom}`, type: 'connexion', ip: req.ip });
    res.json({ message: 'Connexion réussie.', token, user: safeUser });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const getMe = async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, uuid, nom, prenom, email, telephone, role, statut, avatar, adresse, nationalite, date_naissance, created_at FROM users WHERE id = ?',
      [req.user.id]
    );
    if (rows.length === 0) return res.status(404).json({ message: 'Utilisateur non trouvé.' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const updateProfile = async (req, res) => {
  try {
    const { nom, prenom, telephone, adresse, nationalite, date_naissance } = req.body;
    await pool.query(
      'UPDATE users SET nom=?, prenom=?, telephone=?, adresse=?, nationalite=?, date_naissance=? WHERE id=?',
      [nom, prenom, telephone, adresse, nationalite, date_naissance, req.user.id]
    );
    res.json({ message: 'Profil mis à jour.' });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const changePassword = async (req, res) => {
  try {
    const { ancien_password, nouveau_password } = req.body;
    const [rows] = await pool.query('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
    const valid = await bcrypt.compare(ancien_password, rows[0].password_hash);
    if (!valid) return res.status(400).json({ message: 'Ancien mot de passe incorrect.' });

    const hash = await bcrypt.hash(nouveau_password, 12);
    await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, req.user.id]);
    res.json({ message: 'Mot de passe modifié avec succès.' });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ message: 'Email requis.' });

    const [[user]] = await pool.query('SELECT id, prenom, email FROM users WHERE email = ?', [email]);
    // Répondre toujours "succès" pour ne pas divulguer si l'email existe
    if (!user) return res.json({ message: 'Si cet email est enregistré, un lien vous a été envoyé.' });

    const token = crypto.randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + 60 * 60 * 1000); // 1 heure

    await pool.query(
      'UPDATE users SET reset_token = ?, reset_token_expires = ? WHERE id = ?',
      [token, expires, user.id]
    );

    const resetUrl = `${process.env.CLIENT_URL || 'http://localhost:5173'}/reset-password?token=${token}`;
    await emailService.sendResetPassword({ to: user.email, prenom: user.prenom, resetUrl });

    res.json({ message: 'Si cet email est enregistré, un lien vous a été envoyé.' });
  } catch (err) {
    console.error('forgotPassword:', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

const resetPassword = async (req, res) => {
  try {
    const { token, password } = req.body;
    if (!token || !password) return res.status(400).json({ message: 'Token et mot de passe requis.' });
    if (password.length < 8) return res.status(400).json({ message: 'Le mot de passe doit contenir au moins 8 caractères.' });

    const [[user]] = await pool.query(
      'SELECT id, prenom FROM users WHERE reset_token = ? AND reset_token_expires > NOW()',
      [token]
    );
    if (!user) return res.status(400).json({ message: 'Lien invalide ou expiré. Veuillez recommencer.' });

    const hash = await bcrypt.hash(password, 12);
    await pool.query(
      'UPDATE users SET password_hash = ?, reset_token = NULL, reset_token_expires = NULL WHERE id = ?',
      [hash, user.id]
    );

    logActivity({ userId: user.id, userName: user.prenom, userRole: 'user', action: 'Réinitialisation du mot de passe', type: 'connexion', ip: req.ip });
    res.json({ message: 'Mot de passe réinitialisé avec succès.' });
  } catch (err) {
    console.error('resetPassword:', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
};

module.exports = { register, login, getMe, updateProfile, changePassword, forgotPassword, resetPassword };
