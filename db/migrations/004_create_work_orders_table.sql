CREATE TABLE IF NOT EXISTS work_orders (
  id SERIAL PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  description TEXT,
  equipment_id INTEGER REFERENCES equipment(id) ON DELETE CASCADE,
  status VARCHAR(50) NOT NULL DEFAULT 'pending', -- 'pending', 'in_progress', 'completed'
  type VARCHAR(50) NOT NULL DEFAULT 'preventive', -- 'preventive', 'curative'
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  scheduled_date DATE,
  completed_date DATE
);

INSERT INTO work_orders (title, description, equipment_id, status, type, scheduled_date) VALUES
  ('Graissage Roulements', 'Graissage des roulements principaux du séchoir.', 3, 'pending', 'preventive', CURRENT_DATE + INTERVAL '2 days'),
  ('Remplacement Capteur', 'Le capteur de l''ensacheuse B1 est défectueux.', 4, 'in_progress', 'curative', CURRENT_DATE)
ON CONFLICT DO NOTHING;
