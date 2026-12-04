CREATE TABLE IF NOT EXISTS spare_parts (
  id SERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 0,
  min_quantity INTEGER NOT NULL DEFAULT 5,
  price DECIMAL(10, 2),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO spare_parts (name, quantity, min_quantity, price) VALUES
  ('Roulement à billes 6205', 20, 10, 15.50),
  ('Capteur de température', 5, 2, 85.00),
  ('Moteur asynchrone 5kW', 2, 1, 450.00),
  ('Filière Spaghetti 1.5mm', 4, 1, 1200.00)
ON CONFLICT DO NOTHING;
