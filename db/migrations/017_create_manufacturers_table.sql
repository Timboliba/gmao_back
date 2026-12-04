CREATE TABLE IF NOT EXISTS manufacturers (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  category VARCHAR(100) DEFAULT 'Automatisme',
  logo_bg VARCHAR(20) DEFAULT '#008080',
  contact_name VARCHAR(255),
  phone VARCHAR(100),
  email VARCHAR(255),
  address VARCHAR(255),
  machines_count INTEGER DEFAULT 0,
  status VARCHAR(50) DEFAULT 'Standard',
  rating VARCHAR(20) DEFAULT 'A',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
