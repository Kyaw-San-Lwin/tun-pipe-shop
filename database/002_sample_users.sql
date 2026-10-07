-- Optional Timebox 1 sample login accounts.
-- Run this after 001_initial_schema.sql in MySQL Workbench.
-- Both sample accounts use the password: TunPipe@2026

USE tun_pipe_shop;

-- INSERT IGNORE keeps an existing account unchanged if the username already exists.
INSERT IGNORE INTO `user` (username, passwordHash, role, status)
VALUES
  ('owner', '$2b$12$btj8YcQe8h0dO8Cxd4pB9.8.WDPSMYmOVqGp3tuDCluavoQRvFkz2', 'Owner', 'Active'),
  ('staff', '$2b$12$btj8YcQe8h0dO8Cxd4pB9.8.WDPSMYmOVqGp3tuDCluavoQRvFkz2', 'Staff', 'Active');
