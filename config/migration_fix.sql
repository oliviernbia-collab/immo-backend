-- ============================================================
-- MIGRATION — correctifs pour bases déjà importées
-- À exécuter dans phpMyAdmin : onglet "SQL" sur la base peniel_immo
-- ============================================================

USE peniel_immo;

-- 1. Colonnes anti-brute-force dans users
--    (ignorez l'erreur "Duplicate column" si déjà ajoutées)
ALTER TABLE users ADD COLUMN login_attempts INT DEFAULT 0;
ALTER TABLE users ADD COLUMN locked_until DATETIME NULL;

-- 2. Table FAQs
CREATE TABLE IF NOT EXISTS faqs (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  question   TEXT NOT NULL,
  reponse    TEXT NOT NULL,
  categorie  VARCHAR(50) DEFAULT 'general',
  ordre      INT DEFAULT 0,
  actif      BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
