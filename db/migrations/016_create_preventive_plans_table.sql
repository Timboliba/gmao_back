CREATE TABLE IF NOT EXISTS preventive_plans (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  equipment VARCHAR(255) NOT NULL,
  frequency VARCHAR(100) NOT NULL DEFAULT 'Hebdomadaire',
  last_execution VARCHAR(50),
  next_due_date VARCHAR(50),
  status VARCHAR(50) NOT NULL DEFAULT 'ACTIF',
  zone VARCHAR(150),
  equipment_type VARCHAR(150),
  priority VARCHAR(50) DEFAULT 'NORMAL',
  is_overdue BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
