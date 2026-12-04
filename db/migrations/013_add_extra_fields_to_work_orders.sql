-- Alter work_orders table to add extra fields from the new design
ALTER TABLE work_orders 
ADD COLUMN IF NOT EXISTS production_stop BOOLEAN DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS specific_location VARCHAR(255),
ADD COLUMN IF NOT EXISTS detection_date TIMESTAMP;
