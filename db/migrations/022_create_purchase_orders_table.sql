CREATE TABLE IF NOT EXISTS purchase_orders (
  id SERIAL PRIMARY KEY,
  reference VARCHAR(100) NOT NULL,
  supplier_name VARCHAR(255) NOT NULL,
  status VARCHAR(50) NOT NULL DEFAULT 'BROUILLON',
  total_amount NUMERIC(12,2) DEFAULT 0,
  notes TEXT,
  ordered_at TIMESTAMP,
  received_at TIMESTAMP,
  created_by VARCHAR(255),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS purchase_order_items (
  id SERIAL PRIMARY KEY,
  purchase_order_id INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  spare_part_id INTEGER NOT NULL REFERENCES spare_parts(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(10,2) DEFAULT 0
);
