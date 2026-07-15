-- Migration : ajout de la colonne `categorie` à la table logements
-- À exécuter dans phpMyAdmin ou MySQL CLI après démarrage de MySQL (XAMPP)

ALTER TABLE logements
  ADD COLUMN categorie ENUM('souscription', 'vente') NOT NULL DEFAULT 'souscription'
  AFTER statut;
