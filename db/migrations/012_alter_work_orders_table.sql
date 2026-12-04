-- 1. Alter work_orders table to add priority and technician_id
ALTER TABLE work_orders 
ADD COLUMN IF NOT EXISTS priority VARCHAR(50) DEFAULT 'NORMAL',
ADD COLUMN IF NOT EXISTS technician_id INTEGER REFERENCES users(id) ON DELETE SET NULL;

-- 2. Insert mock technicians with role 'TECHNICIAN'
INSERT INTO users (username, password, role, full_name, employee_id, department, contract_type, start_date)
VALUES 
  ('marc.lemoine@gmao.com', 'Pass@2026', 'TECHNICIAN', 'Marc Lemoine', 'EMP-003', 'Maintenance', 'CDI', CURRENT_DATE),
  ('sarah.bernard@gmao.com', 'Pass@2026', 'TECHNICIAN', 'Sarah Bernard', 'EMP-004', 'Maintenance', 'CDI', CURRENT_DATE),
  ('jean.dupont@gmao.com', 'Pass@2026', 'TECHNICIAN', 'Jean Dupont', 'EMP-005', 'Maintenance', 'CDI', CURRENT_DATE)
ON CONFLICT (username) DO NOTHING;

-- 3. Insert mock equipment to match the design screenshot exactly
INSERT INTO equipment (name, type, status, acquisition_date, internal_code, criticality)
VALUES
  ('Presse Hydraulique #4 - Vérin principal', 'Hydraulique', 'operational', CURRENT_DATE, 'EQP-INT-001', 'Haute'),
  ('Convoyeur B2 - Capteur optique', 'Convoyeur', 'operational', CURRENT_DATE, 'EQP-INT-002', 'Haute'),
  ('Compresseur Air-G1 - Filtre air', 'Compresseur', 'operational', CURRENT_DATE, 'EQP-INT-003', 'Moyenne'),
  ('Moteur Triphasé M22', 'Moteur', 'operational', CURRENT_DATE, 'EQP-INT-004', 'Moyenne'),
  ('Poste Soudure Robotisé', 'Soudure', 'operational', CURRENT_DATE, 'EQP-INT-005', 'Haute'),
  ('Centrale Traitement Air', 'Ventilation', 'operational', CURRENT_DATE, 'EQP-INT-006', 'Moyenne'),
  ('Pompe relevage P-01', 'Pompe', 'operational', CURRENT_DATE, 'EQP-INT-007', 'Moyenne'),
  ('Ascenseur Service Nord', 'Ascenseur', 'operational', CURRENT_DATE, 'EQP-INT-008', 'Moyenne'),
  ('Machine CNC #12', 'Usinage', 'operational', CURRENT_DATE, 'EQP-INT-009', 'Haute'),
  ('Disjoncteur Principal TGBT', 'Électricité', 'operational', CURRENT_DATE, 'EQP-INT-010', 'Haute'),
  ('Vanne Vapeur V-44', 'Vanne', 'operational', CURRENT_DATE, 'EQP-INT-011', 'Moyenne')
ON CONFLICT (internal_code) DO NOTHING;

-- 4. Delete existing mock work orders to start fresh with clean mock data
DELETE FROM work_orders;

-- 5. Insert mock work orders mapping exactly to the design screenshot
INSERT INTO work_orders (title, description, equipment_id, status, type, priority, technician_id, created_at)
SELECT 
  'Panne vérin principal',
  'Le vérin principal fuit.',
  e.id,
  'EN COURS',
  'Correctif',
  'URGENT',
  u.id,
  '2024-05-24 08:32:00'
FROM equipment e, users u 
WHERE e.name = 'Presse Hydraulique #4 - Vérin principal' AND u.full_name = 'Marc Lemoine';

INSERT INTO work_orders (title, description, equipment_id, status, type, priority, technician_id, created_at)
SELECT 
  'Entretien capteur optique',
  'Vérification périodique.',
  e.id,
  'PLANIFIÉ',
  'Préventif',
  'ÉLEVÉ',
  u.id,
  '2024-05-24 07:15:00'
FROM equipment e, users u 
WHERE e.name = 'Convoyeur B2 - Capteur optique' AND u.full_name = 'Sarah Bernard';

INSERT INTO work_orders (title, description, equipment_id, status, type, priority, technician_id, created_at)
SELECT 
  'Remplacement filtre à air',
  'Filtre colmaté.',
  e.id,
  'À VALIDER',
  'Correctif',
  'NORMAL',
  NULL,
  '2024-05-23 16:45:00'
FROM equipment e 
WHERE e.name = 'Compresseur Air-G1 - Filtre air';

INSERT INTO work_orders (title, description, equipment_id, status, type, priority, technician_id, created_at)
SELECT 
  'Graissage moteur triphasé',
  'Graissage des roulements.',
  e.id,
  'TERMINÉ',
  'Préventif',
  'NORMAL',
  u.id,
  '2024-05-23 14:10:00'
FROM equipment e, users u 
WHERE e.name = 'Moteur Triphasé M22' AND u.full_name = 'Jean Dupont';

INSERT INTO work_orders (title, description, equipment_id, status, type, priority, technician_id, created_at)
SELECT 
  'Calibrage poste soudure',
  'Défaut de précision.',
  e.id,
  'EN ATTENTE',
  'Correctif',
  'URGENT',
  u.id,
  '2024-05-23 11:20:00'
FROM equipment e, users u 
WHERE e.name = 'Poste Soudure Robotisé' AND u.full_name = 'Marc Lemoine';

INSERT INTO work_orders (title, description, equipment_id, status, type, priority, technician_id, created_at)
SELECT 
  'Filtre CTA',
  'Changement des filtres.',
  e.id,
  'TERMINÉ',
  'Préventif',
  'ÉLEVÉ',
  u.id,
  '2024-05-23 09:05:00'
FROM equipment e, users u 
WHERE e.name = 'Centrale Traitement Air' AND u.full_name = 'Sarah Bernard';

INSERT INTO work_orders (title, description, equipment_id, status, type, priority, technician_id, created_at)
SELECT 
  'Panne pompe de relevage',
  'Surchauffe moteur.',
  e.id,
  'À VALIDER',
  'Correctif',
  'NORMAL',
  NULL,
  '2024-05-22 17:30:00'
FROM equipment e 
WHERE e.name = 'Pompe relevage P-01';

INSERT INTO work_orders (title, description, equipment_id, status, type, priority, technician_id, created_at)
SELECT 
  'Inspection câble ascenseur',
  'Contrôle annuel de sécurité.',
  e.id,
  'PLANIFIÉ',
  'Préventif',
  'NORMAL',
  u.id,
  '2024-05-22 15:45:00'
FROM equipment e, users u 
WHERE e.name = 'Ascenseur Service Nord' AND u.full_name = 'Jean Dupont';

INSERT INTO work_orders (title, description, equipment_id, status, type, priority, technician_id, created_at)
SELECT 
  'Ajustement broche CNC',
  'Jeu constaté.',
  e.id,
  'TERMINÉ',
  'Correctif',
  'NORMAL',
  u.id,
  '2024-05-22 10:12:00'
FROM equipment e, users u 
WHERE e.name = 'Machine CNC #12' AND u.full_name = 'Marc Lemoine';

INSERT INTO work_orders (title, description, equipment_id, status, type, priority, technician_id, created_at)
SELECT 
  'Coupure disjoncteur principal',
  'Déclenchement intempestif.',
  e.id,
  'EN COURS',
  'Correctif',
  'URGENT',
  u.id,
  '2024-05-22 08:00:00'
FROM equipment e, users u 
WHERE e.name = 'Disjoncteur Principal TGBT' AND u.full_name = 'Sarah Bernard';

INSERT INTO work_orders (title, description, equipment_id, status, type, priority, technician_id, created_at)
SELECT 
  'Contrôle vanne vapeur',
  'Vérification d''étanchéité.',
  e.id,
  'À VALIDER',
  'Préventif',
  'NORMAL',
  NULL,
  '2024-05-21 16:20:00'
FROM equipment e 
WHERE e.name = 'Vanne Vapeur V-44';
