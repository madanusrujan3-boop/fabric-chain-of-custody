-- Chain of Custody System - MySQL schema
CREATE DATABASE IF NOT EXISTS chain_of_custody CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE chain_of_custody;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(50) NOT NULL UNIQUE,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(120) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin','investigator','analyst','custodian','auditor') NOT NULL,
  badge_number VARCHAR(40),
  department VARCHAR(120),
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  last_login TIMESTAMP NULL
);

CREATE TABLE IF NOT EXISTS cases (
  id INT AUTO_INCREMENT PRIMARY KEY,
  case_number VARCHAR(40) NOT NULL UNIQUE,
  title VARCHAR(200) NOT NULL,
  description TEXT,
  status ENUM('open','under_review','closed') NOT NULL DEFAULT 'open',
  lead_investigator_id INT,
  created_by INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (lead_investigator_id) REFERENCES users(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS evidence (
  id INT AUTO_INCREMENT PRIMARY KEY,
  evidence_id VARCHAR(40) NOT NULL UNIQUE,
  case_id INT NOT NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT,
  evidence_type ENUM('disk_image','mobile_device','document','network_capture','memory_dump','media','other') NOT NULL,
  original_filename VARCHAR(255),
  stored_filename VARCHAR(255),
  file_size BIGINT,
  mime_type VARCHAR(120),
  sha256_hash CHAR(64) NOT NULL,
  collection_location VARCHAR(255),
  collected_at DATETIME,
  collected_by INT NOT NULL,
  current_custodian_id INT NOT NULL,
  status ENUM('collected','in_storage','under_analysis','in_transit','presented_in_court','archived') NOT NULL DEFAULT 'collected',
  ledger_tx_id VARCHAR(128),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (case_id) REFERENCES cases(id),
  FOREIGN KEY (collected_by) REFERENCES users(id),
  FOREIGN KEY (current_custodian_id) REFERENCES users(id)
);

-- Off-chain mirror of custody events (the ledger is the source of truth)
CREATE TABLE IF NOT EXISTS custody_events (
  id INT AUTO_INCREMENT PRIMARY KEY,
  evidence_id VARCHAR(40) NOT NULL,
  event_type ENUM('REGISTERED','TRANSFERRED','ACTION','STATUS_CHANGED','VERIFIED') NOT NULL,
  actor_id INT NOT NULL,
  from_user_id INT NULL,
  to_user_id INT NULL,
  details TEXT,
  hash_at_event CHAR(64),
  ledger_tx_id VARCHAR(128),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (evidence_id) REFERENCES evidence(evidence_id),
  FOREIGN KEY (actor_id) REFERENCES users(id),
  INDEX (evidence_id)
);

-- Used only when LEDGER_MODE=local: a hash-chained, append-only ledger
CREATE TABLE IF NOT EXISTS ledger_blocks (
  block_number INT PRIMARY KEY,
  tx_id VARCHAR(128) NOT NULL UNIQUE,
  evidence_id VARCHAR(40) NOT NULL,
  function_name VARCHAR(60) NOT NULL,
  payload JSON NOT NULL,
  previous_hash CHAR(64) NOT NULL,
  block_hash CHAR(64) NOT NULL,
  created_at TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3),
  INDEX (evidence_id)
);

-- Every API access attempt, including denied ones
CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NULL,
  username VARCHAR(50),
  role VARCHAR(20),
  action VARCHAR(80) NOT NULL,
  resource VARCHAR(120),
  outcome ENUM('success','denied','failure') NOT NULL,
  ip_address VARCHAR(64),
  details TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX (user_id), INDEX (created_at)
);

-- Block UPDATE/DELETE on append-only tables
DROP TRIGGER IF EXISTS ledger_no_update;
DROP TRIGGER IF EXISTS ledger_no_delete;
DROP TRIGGER IF EXISTS custody_no_update;
DROP TRIGGER IF EXISTS custody_no_delete;
DELIMITER $$
CREATE TRIGGER ledger_no_update BEFORE UPDATE ON ledger_blocks FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ledger_blocks is append-only'$$
CREATE TRIGGER ledger_no_delete BEFORE DELETE ON ledger_blocks FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ledger_blocks is append-only'$$
CREATE TRIGGER custody_no_update BEFORE UPDATE ON custody_events FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'custody_events is append-only'$$
CREATE TRIGGER custody_no_delete BEFORE DELETE ON custody_events FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'custody_events is append-only'$$
DELIMITER ;
