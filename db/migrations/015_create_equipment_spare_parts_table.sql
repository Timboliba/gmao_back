CREATE TABLE IF NOT EXISTS equipment_spare_parts (
  id SERIAL PRIMARY KEY,
  equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  spare_part_id INTEGER NOT NULL REFERENCES spare_parts(id) ON DELETE CASCADE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(equipment_id, spare_part_id)
);

-- Seed associations safely inside a block
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM equipment WHERE id = 2) AND EXISTS (SELECT 1 FROM spare_parts WHERE id = 1) THEN
    INSERT INTO equipment_spare_parts (equipment_id, spare_part_id) VALUES (2, 1) ON CONFLICT DO NOTHING;
  END IF;
  
  IF EXISTS (SELECT 1 FROM equipment WHERE id = 2) AND EXISTS (SELECT 1 FROM spare_parts WHERE id = 2) THEN
    INSERT INTO equipment_spare_parts (equipment_id, spare_part_id) VALUES (2, 2) ON CONFLICT DO NOTHING;
  END IF;

  IF EXISTS (SELECT 1 FROM equipment WHERE id = 2) AND EXISTS (SELECT 1 FROM spare_parts WHERE id = 4) THEN
    INSERT INTO equipment_spare_parts (equipment_id, spare_part_id) VALUES (2, 4) ON CONFLICT DO NOTHING;
  END IF;
END $$;
