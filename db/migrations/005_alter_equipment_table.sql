-- 1. Ajout des champs d'Identification
ALTER TABLE equipment 
ADD COLUMN internal_code VARCHAR(50) UNIQUE,
ADD COLUMN serial_number VARCHAR(100),
ADD COLUMN manufacturer VARCHAR(100),
ADD COLUMN model VARCHAR(100),
ADD COLUMN photo_url VARCHAR(255);

-- 2. Ajout des champs de Localisation détaillée
ALTER TABLE equipment 
ADD COLUMN site VARCHAR(100),
ADD COLUMN building VARCHAR(100),
ADD COLUMN zone VARCHAR(100),
ADD COLUMN exact_location VARCHAR(150);

-- 3. Ajout des champs de Maintenance
ALTER TABLE equipment 
ADD COLUMN criticality VARCHAR(50),
ADD COLUMN counter_type VARCHAR(50),
ADD COLUMN warranty_expiration DATE;

-- 4. Ajout des Caractéristiques Techniques
ALTER TABLE equipment 
ADD COLUMN technical_specs JSONB,
ADD COLUMN technical_description TEXT;

-- 5. Création d'une table pour les Documents
CREATE TABLE IF NOT EXISTS equipment_documents (
  id SERIAL PRIMARY KEY,
  equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  file_name VARCHAR(255) NOT NULL,
  file_url VARCHAR(255) NOT NULL,
  document_type VARCHAR(50),
  uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
