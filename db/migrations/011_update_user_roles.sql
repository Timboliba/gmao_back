-- Migrate existing user roles to uppercase equivalents
UPDATE users SET role = 'SUPER_ADMIN' WHERE role = 'superAdmin';
UPDATE users SET role = 'ADMIN' WHERE role = 'manager';
UPDATE users SET role = 'TECHNICIAN' WHERE role = 'technician';
