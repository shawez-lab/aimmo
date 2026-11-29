-- DS019b2 · préparation technique sur l'appareil, distincte des corrections visuelles [R130, R46].
-- Ajout seul : les certificats historiques ne reçoivent aucune attestation rétroactive de nettoyage.
ALTER TABLE photo_certificates ADD COLUMN publication_preparation TEXT NOT NULL DEFAULT 'none'
  CHECK (publication_preparation IN ('none', 'jpeg_srgb'));
