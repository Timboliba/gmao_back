-- Migration to support media and technical datasheet PDF uploads in spare parts
ALTER TABLE spare_parts
ADD COLUMN photo_url TEXT,
ADD COLUMN tech_sheet_name VARCHAR(255),
ADD COLUMN tech_sheet_url TEXT;
