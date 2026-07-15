-- ============================================================
-- PÉNIEL IMMOBILIER — Migration V2
-- Ajouter les tables dossiers_juridiques, mensualites
-- Mettre à jour les rôles utilisateurs
-- ============================================================

USE peniel_immo;

-- ── 1. Nouveaux rôles ────────────────────────────────────────
ALTER TABLE users MODIFY COLUMN role
  ENUM('client','admin','notaire','marketing','constructeur','banque','sci')
  DEFAULT 'client';

-- ── 2. Table dossiers_juridiques ─────────────────────────────
CREATE TABLE IF NOT EXISTS dossiers_juridiques (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  uuid            VARCHAR(36)  NOT NULL UNIQUE,
  commande_id     INT          NOT NULL,
  notaire_id      INT,
  statut          ENUM('ouvert','en_cours','signe','complete','rejete') DEFAULT 'ouvert',
  contrat_url     VARCHAR(500),
  quittance_url   VARCHAR(500),
  notes           TEXT,
  date_signature  DATE,
  date_remise     DATE,
  created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (commande_id) REFERENCES commandes(id),
  FOREIGN KEY (notaire_id)  REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_dossiers_commande ON dossiers_juridiques(commande_id);
CREATE INDEX IF NOT EXISTS idx_dossiers_statut   ON dossiers_juridiques(statut);

-- ── 3. Table mensualites ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS mensualites (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  commande_id     INT          NOT NULL,
  numero          INT          NOT NULL,
  date_echeance   DATE         NOT NULL,
  montant         DECIMAL(15,2) NOT NULL,
  statut          ENUM('a_venir','en_retard','paye','exonere') DEFAULT 'a_venir',
  paiement_id     INT,
  rappel_j7_envoye  BOOLEAN DEFAULT FALSE,
  rappel_j3_envoye  BOOLEAN DEFAULT FALSE,
  rappel_j1_envoye  BOOLEAN DEFAULT FALSE,
  rappel_j7_retard  BOOLEAN DEFAULT FALSE,
  rappel_j30_retard BOOLEAN DEFAULT FALSE,
  rappel_j60_retard BOOLEAN DEFAULT FALSE,
  created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (commande_id) REFERENCES commandes(id),
  FOREIGN KEY (paiement_id) REFERENCES paiements(id)
);

CREATE INDEX IF NOT EXISTS idx_mensualites_commande  ON mensualites(commande_id);
CREATE INDEX IF NOT EXISTS idx_mensualites_echeance  ON mensualites(date_echeance);
CREATE INDEX IF NOT EXISTS idx_mensualites_statut    ON mensualites(statut);

-- ── 4. Table faqs ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS faqs (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  question    TEXT         NOT NULL,
  reponse     TEXT         NOT NULL,
  categorie   VARCHAR(100) DEFAULT 'general',
  ordre       INT          DEFAULT 0,
  actif       BOOLEAN      DEFAULT TRUE,
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- Données FAQ initiales
INSERT INTO faqs (question, reponse, categorie, ordre) VALUES
('Comment fonctionne le système de pré-vente ?', 'Vous choisissez un logement, payez un apport initial, puis remboursez le reste en mensualités sur 240 mois (20 ans). Le logement vous est livré dans les 24 à 27 mois suivant la réservation.', 'general', 1),
('Quel est le montant de l''apport initial ?', 'L''apport varie selon le produit : 6 100 USD pour le SOA450 (F3 Social), 11 145 USD pour l''ECO750 (F3 Économique), et 1 000 USD pour la parcelle SOA45.', 'paiement', 2),
('Comment puis-je payer mes mensualités ?', 'Vous pouvez payer via Mobile Money (Airtel Money, Orange Money, M-Pesa) ou par virement bancaire. La preuve de paiement doit être uploadée sur la plateforme.', 'paiement', 3),
('Qu''est-ce que le KYC et pourquoi est-il obligatoire ?', 'Le KYC (Know Your Customer) est la vérification de votre identité. Il est obligatoire avant toute réservation pour sécuriser les transactions et se conformer à la législation congolaise.', 'inscription', 4),
('Quels documents KYC sont requis ?', 'Vous devez fournir : une pièce d''identité nationale valide, un justificatif de domicile, et une photo selfie avec votre pièce d''identité.', 'inscription', 5),
('Combien de temps prend la validation du KYC ?', 'La validation manuelle prend généralement entre 24 et 48 heures ouvrables après soumission de vos documents.', 'inscription', 6),
('Que se passe-t-il en cas de retard de paiement ?', 'J+1 : rappel par SMS et email. J+7 : second rappel avec avertissement. J+30 : mise en demeure. J+60 : suspension du dossier et transfert au service contentieux.', 'paiement', 7),
('Où sont situés les logements ?', 'Nos logements sont situés à Peniel-Kikimi, Commune de la N''Sele, Province de Kinshasa, République Démocratique du Congo.', 'general', 8),
('Comment contacter un notaire ?', 'Une fois votre dossier en cours de validation, vous pouvez prendre rendez-vous avec un notaire directement depuis votre tableau de bord.', 'juridique', 9),
('Puis-je annuler ma réservation ?', 'Les conditions d''annulation sont définies dans votre contrat. Contactez notre équipe pour toute demande d''annulation.', 'general', 10);

-- ── 5. Champ login_attempts pour blocage compte ───────────────
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS login_attempts    INT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until      DATETIME,
  ADD COLUMN IF NOT EXISTS statut_kyc        ENUM('non_soumis','en_attente','valide','rejete') DEFAULT 'non_soumis';

-- ── 6. Créer un dossier juridique automatiquement pour les commandes existantes ──
INSERT INTO dossiers_juridiques (uuid, commande_id, statut)
SELECT UUID(), id, 'ouvert' FROM commandes
WHERE id NOT IN (SELECT commande_id FROM dossiers_juridiques);
