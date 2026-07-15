-- ============================================================
-- PÉNIEL IMMOBILIER - Base de données
-- ============================================================

CREATE DATABASE IF NOT EXISTS peniel_immo CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE peniel_immo;

-- Utilisateurs
CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uuid VARCHAR(36) NOT NULL UNIQUE,
  nom VARCHAR(100) NOT NULL,
  prenom VARCHAR(100) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  telephone VARCHAR(20),
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('client', 'admin', 'notaire', 'marketing') DEFAULT 'client',
  statut ENUM('actif', 'inactif', 'suspendu') DEFAULT 'actif',
  avatar VARCHAR(255),
  adresse TEXT,
  nationalite VARCHAR(100),
  piece_identite VARCHAR(255),
  date_naissance DATE,
  login_attempts INT DEFAULT 0,
  locked_until DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- Logements
CREATE TABLE IF NOT EXISTS logements (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code_produit VARCHAR(50) NOT NULL UNIQUE,
  nom VARCHAR(150) NOT NULL,
  type ENUM('social', 'economique', 'premium', 'foncier') NOT NULL,
  superficie DECIMAL(10,2),
  nb_chambres INT DEFAULT 0,
  nb_salles_eau INT DEFAULT 0,
  prix_total DECIMAL(15,2) NOT NULL,
  cle_validation DECIMAL(15,2),
  mensualite DECIMAL(15,2),
  loyer_mensuel DECIMAL(15,2),
  duree_paiement INT DEFAULT 240,
  localite VARCHAR(100),
  province VARCHAR(100),
  adresse TEXT,
  description TEXT,
  disponibilite_mois INT,
  statut ENUM('disponible', 'reserve', 'vendu', 'indisponible') DEFAULT 'disponible',
  images JSON,
  features JSON,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- Commandes / Réservations
CREATE TABLE IF NOT EXISTS commandes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uuid VARCHAR(36) NOT NULL UNIQUE,
  user_id INT NOT NULL,
  logement_id INT NOT NULL,
  numero_commande VARCHAR(50) NOT NULL UNIQUE,
  statut ENUM('en_attente', 'paiement_recu', 'en_validation', 'valide', 'rejete', 'livre') DEFAULT 'en_attente',
  montant_total DECIMAL(15,2) NOT NULL,
  montant_paye DECIMAL(15,2) DEFAULT 0,
  notes TEXT,
  date_signature DATE,
  date_livraison_prevue DATE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (logement_id) REFERENCES logements(id)
);

-- Paiements
CREATE TABLE IF NOT EXISTS paiements (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uuid VARCHAR(36) NOT NULL UNIQUE,
  commande_id INT NOT NULL,
  user_id INT NOT NULL,
  montant DECIMAL(15,2) NOT NULL,
  methode ENUM('mobile_money', 'carte', 'virement', 'especes') NOT NULL,
  statut ENUM('en_attente', 'confirme', 'rejete', 'rembourse') DEFAULT 'en_attente',
  reference_externe VARCHAR(100),
  preuve_paiement VARCHAR(255),
  type_paiement ENUM('apport', 'mensualite', 'frais_dossier', 'adhesion') DEFAULT 'apport',
  notes TEXT,
  valide_par INT,
  date_validation TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (commande_id) REFERENCES commandes(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

-- Documents
CREATE TABLE IF NOT EXISTS documents (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uuid VARCHAR(36) NOT NULL UNIQUE,
  commande_id INT NOT NULL,
  user_id INT NOT NULL,
  type ENUM('bon_commande', 'facture_proforma', 'contrat', 'quittance', 'piece_identite', 'autre') NOT NULL,
  nom VARCHAR(255) NOT NULL,
  chemin VARCHAR(500) NOT NULL,
  genere_par ENUM('systeme', 'admin', 'notaire') DEFAULT 'systeme',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (commande_id) REFERENCES commandes(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

-- Rendez-vous notaire
CREATE TABLE IF NOT EXISTS rendez_vous (
  id INT AUTO_INCREMENT PRIMARY KEY,
  commande_id INT NOT NULL,
  user_id INT NOT NULL,
  notaire_id INT,
  date_rdv DATETIME NOT NULL,
  statut ENUM('planifie', 'confirme', 'effectue', 'annule') DEFAULT 'planifie',
  notes TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (commande_id) REFERENCES commandes(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

-- Notifications
CREATE TABLE IF NOT EXISTS notifications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  titre VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  type ENUM('info', 'succes', 'alerte', 'erreur') DEFAULT 'info',
  lu BOOLEAN DEFAULT FALSE,
  lien VARCHAR(255),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

-- ============================================================
-- INDEX PERFORMANCES
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_users_email        ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_role         ON users(role);
CREATE INDEX IF NOT EXISTS idx_logements_type     ON logements(type);
CREATE INDEX IF NOT EXISTS idx_logements_statut   ON logements(statut);
CREATE INDEX IF NOT EXISTS idx_logements_localite ON logements(localite);
CREATE INDEX IF NOT EXISTS idx_logements_prix     ON logements(prix_total);
CREATE INDEX IF NOT EXISTS idx_commandes_user     ON commandes(user_id);
CREATE INDEX IF NOT EXISTS idx_commandes_statut   ON commandes(statut);
CREATE INDEX IF NOT EXISTS idx_paiements_user     ON paiements(user_id);
CREATE INDEX IF NOT EXISTS idx_paiements_commande ON paiements(commande_id);
CREATE INDEX IF NOT EXISTS idx_paiements_statut   ON paiements(statut);
CREATE INDEX IF NOT EXISTS idx_notifs_user        ON notifications(user_id, lu);

-- ============================================================
-- TABLES NOUVELLES
-- ============================================================
CREATE TABLE IF NOT EXISTS mobile_paiements (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uuid VARCHAR(36) NOT NULL UNIQUE,
  commande_id INT NOT NULL,
  user_id INT NOT NULL,
  provider ENUM('orange_money','airtel_money','mpesa') NOT NULL,
  telephone VARCHAR(20) NOT NULL,
  montant DECIMAL(15,2) NOT NULL,
  statut ENUM('initie','en_attente','confirme','rejete','expire') DEFAULT 'initie',
  transaction_id VARCHAR(100),
  provider_ref VARCHAR(100),
  type_paiement ENUM('apport','mensualite','frais_dossier') DEFAULT 'apport',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (commande_id) REFERENCES commandes(id),
  FOREIGN KEY (user_id)     REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS escrow_accounts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  commande_id INT NOT NULL UNIQUE,
  montant_total DECIMAL(15,2) NOT NULL,
  montant_verse DECIMAL(15,2) DEFAULT 0,
  statut ENUM('ouvert','partiel','complet','libere','rembourse') DEFAULT 'ouvert',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (commande_id) REFERENCES commandes(id)
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  room_id VARCHAR(100) NOT NULL,
  sender_id INT NOT NULL,
  sender_nom VARCHAR(200) NOT NULL,
  sender_role VARCHAR(50) NOT NULL,
  message TEXT NOT NULL,
  lu BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_room (room_id),
  INDEX idx_sender (sender_id)
);

-- ============================================================
-- DONNÉES INITIALES
-- ============================================================

-- Admin par défaut (password: Admin@123)
INSERT INTO users (uuid, nom, prenom, email, telephone, password_hash, role) VALUES
('00000000-0000-0000-0000-000000000001', 'Admin', 'Péniel', 'admin@peniel-immo.com', '+243000000000',
 '$2a$12$LQv3c1yqBWVHxkd0LHAkCOYz6TiGniPg7Vz1vQ6CblRUvJ4xWORQy', 'admin');

-- Logements
INSERT INTO logements (code_produit, nom, type, superficie, nb_chambres, nb_salles_eau, prix_total, cle_validation, mensualite, loyer_mensuel, duree_paiement, localite, province, adresse, description, disponibilite_mois, statut, features) VALUES
('SOA450', 'F3 Social - SOA450', 'social', 100.00, 2, 2, 41100.00, 6100.00, 145.83, 200.00, 240, 'N\'Sele', 'Kinshasa',
 'Peniel-Kikimi Q/Ndjili Bracerie, Commune de la Nsele, Province de Kinshasa, RDC',
 'Appartement F3 social écologique avec 2 chambres, salon, cuisine aménagée et parking collectif', 27, 'disponible',
 '["2 Chambres", "Salon + Cuisine", "2 Salles d\'eau", "Toilette visiteur", "Parking collectif 20m²", "Écologique"]'),

('ECO750', 'F3 Économique - ECO750', 'economique', 150.00, 3, 2, 75100.00, 11145.00, 266.48, 350.00, 240, 'N\'Sele', 'Kinshasa',
 'Peniel-Kikimi, Commune de la Nsele, Province de Kinshasa, RDC',
 'Appartement F3 économique spacieux avec finitions haut de gamme', 30, 'disponible',
 '["3 Chambres", "Salon + Cuisine", "2 Salles d\'eau", "Parking privé", "Jardin", "Écologique"]'),

('ECO950', 'F4 Premium - ECO950', 'premium', 200.00, 4, 3, 95000.00, 14100.00, 337.50, 450.00, 240, 'N\'Sele', 'Kinshasa',
 'Peniel-Kikimi, Commune de la Nsele, Province de Kinshasa, RDC',
 'Appartement F4 premium avec terrasse et vue panoramique', 36, 'disponible',
 '["4 Chambres", "Grand Salon", "Cuisine équipée", "3 Salles d\'eau", "Terrasse", "Parking privé", "Sécurité 24h"]'),

('SOA45', 'Parcelle Foncière - SOA45', 'foncier', 300.00, 0, 0, 5100.00, 1000.00, 212.50, 0.00, 24, 'N\'Sele', 'Kinshasa',
 'Urbanisée Péniel-Kikimi, Commune de la Nsele, Province de Kinshasa, RDC',
 'Parcelle de terrain urbanisée 15x20m dans le lotissement Péniel-Kikimi. Coût promo 17$/m²', 0, 'disponible',
 '["300 m² (15x20m)", "Titre foncier", "Viabilisée", "Eau et électricité", "Accès route bitumée", "Disponibilité immédiate"]');


-- ============================================================
-- JOURNAL D'ACTIVITÉ
-- ============================================================
CREATE TABLE IF NOT EXISTS journal_activites (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  user_id     INT,
  user_nom    VARCHAR(150),
  user_role   VARCHAR(50),
  action      VARCHAR(255) NOT NULL,
  type        ENUM('connexion','inscription','commande','paiement','logement','notaire','utilisateur','autre') DEFAULT 'autre',
  entity_id   INT,
  details     TEXT,
  ip          VARCHAR(50),
  created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_type       (type),
  INDEX idx_user_id    (user_id),
  INDEX idx_created_at (created_at)
);

-- ============================================================
-- FAQs
-- ============================================================
CREATE TABLE IF NOT EXISTS faqs (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  question   TEXT NOT NULL,
  reponse    TEXT NOT NULL,
  categorie  VARCHAR(50) DEFAULT 'general',
  ordre      INT DEFAULT 0,
  actif      BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
