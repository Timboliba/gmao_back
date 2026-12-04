CREATE TABLE IF NOT EXISTS equipment (
  id SERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  type VARCHAR(100) NOT NULL, -- e.g., 'Extrudeuse', 'Séchoir', 'Ensacheuse'
  status VARCHAR(50) NOT NULL DEFAULT 'operational', -- 'operational', 'maintenance', 'out_of_service'
  location VARCHAR(100),
  acquisition_date DATE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Seed some default pasta production equipment
INSERT INTO equipment (name, type, status, location) VALUES
  ('Extrudeuse Pates Longues (Spaghetti)', 'Extrudeuse', 'operational', 'Ligne 1'),
  ('Extrudeuse Pates Courtes', 'Extrudeuse', 'operational', 'Ligne 2'),
  ('Séchoir Continu A1', 'Séchoir', 'operational', 'Ligne 1'),
  ('Ensacheuse Automatique B1', 'Ensacheuse', 'maintenance', 'Ligne 1')
ON CONFLICT DO NOTHING;
