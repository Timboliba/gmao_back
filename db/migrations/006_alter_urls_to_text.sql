-- Modification pour supporter les images et documents en Base64 (Option 2)
ALTER TABLE equipment
ALTER COLUMN photo_url TYPE TEXT;

ALTER TABLE equipment_documents
ALTER COLUMN file_url TYPE TEXT;
