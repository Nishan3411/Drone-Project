CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  display_name VARCHAR(120) NOT NULL,
  role ENUM('observer','operator','commander','admin') NOT NULL DEFAULT 'observer',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
);

CREATE TABLE IF NOT EXISTS drones (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  model VARCHAR(120), firmware VARCHAR(80), status VARCHAR(32) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
);

CREATE TABLE IF NOT EXISTS missions (
  id VARCHAR(64) PRIMARY KEY,
  drone_id VARCHAR(64), commander_id CHAR(36), name VARCHAR(160) NOT NULL,
  type VARCHAR(80) NOT NULL, operation_area VARCHAR(160) NOT NULL,
  status ENUM('PLANNED','PREFLIGHT','ACTIVE','PAUSED','RTH','COMPLETED','ABORTED','FAILED') NOT NULL,
  started_at DATETIME(3), ended_at DATETIME(3), created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (drone_id) REFERENCES drones(id), FOREIGN KEY (commander_id) REFERENCES users(id),
  INDEX idx_missions_status_created (status, created_at)
);

CREATE TABLE IF NOT EXISTS waypoints (
  id CHAR(36) PRIMARY KEY, mission_id VARCHAR(64) NOT NULL, sequence_no INT NOT NULL,
  name VARCHAR(120) NOT NULL, kind VARCHAR(32) NOT NULL, latitude DECIMAL(10,7) NOT NULL,
  longitude DECIMAL(10,7) NOT NULL, altitude_m DECIMAL(8,2) NOT NULL, status VARCHAR(24) NOT NULL,
  FOREIGN KEY (mission_id) REFERENCES missions(id) ON DELETE CASCADE, UNIQUE KEY uq_waypoint_order (mission_id, sequence_no)
);

CREATE TABLE IF NOT EXISTS telemetry (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, mission_id VARCHAR(64) NOT NULL, drone_id VARCHAR(64) NOT NULL,
  recorded_at DATETIME(3) NOT NULL, latitude DECIMAL(10,7), longitude DECIMAL(10,7), altitude_m DECIMAL(8,2),
  speed_mps DECIMAL(8,2), vertical_speed_mps DECIMAL(8,2), heading_deg DECIMAL(6,2), battery_pct DECIMAL(5,2),
  signal_pct DECIMAL(5,2), satellites SMALLINT, payload JSON,
  FOREIGN KEY (mission_id) REFERENCES missions(id) ON DELETE CASCADE,
  INDEX idx_telemetry_mission_time (mission_id, recorded_at)
);

CREATE TABLE IF NOT EXISTS detections (
  id VARCHAR(64) PRIMARY KEY, mission_id VARCHAR(64) NOT NULL, class VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL, priority VARCHAR(16) NOT NULL, confidence DECIMAL(5,2) NOT NULL,
  latitude DECIMAL(10,7), longitude DECIMAL(10,7), first_seen_at DATETIME(3) NOT NULL, last_seen_at DATETIME(3) NOT NULL,
  bbox JSON, model_version VARCHAR(80), FOREIGN KEY (mission_id) REFERENCES missions(id) ON DELETE CASCADE,
  INDEX idx_detection_mission_seen (mission_id, last_seen_at)
);

CREATE TABLE IF NOT EXISTS alerts (
  id VARCHAR(64) PRIMARY KEY, mission_id VARCHAR(64) NOT NULL, severity VARCHAR(16) NOT NULL,
  category VARCHAR(32) NOT NULL, title VARCHAR(160) NOT NULL, message TEXT NOT NULL,
  latitude DECIMAL(10,7), longitude DECIMAL(10,7), status VARCHAR(24) NOT NULL,
  acknowledged_by CHAR(36), acknowledged_at DATETIME(3), created_at DATETIME(3) NOT NULL,
  FOREIGN KEY (mission_id) REFERENCES missions(id) ON DELETE CASCADE, FOREIGN KEY (acknowledged_by) REFERENCES users(id),
  INDEX idx_alerts_mission_status (mission_id, status, created_at)
);

CREATE TABLE IF NOT EXISTS payloads (
  id VARCHAR(64) PRIMARY KEY, name VARCHAR(120) NOT NULL, type VARCHAR(80) NOT NULL,
  weight_kg DECIMAL(6,3) NOT NULL, reusable BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS mission_payloads (
  id CHAR(36) PRIMARY KEY, mission_id VARCHAR(64) NOT NULL, payload_id VARCHAR(64) NOT NULL,
  target_detection_id VARCHAR(64), status VARCHAR(24) NOT NULL, mechanism_status VARCHAR(24) NOT NULL,
  FOREIGN KEY (mission_id) REFERENCES missions(id), FOREIGN KEY (payload_id) REFERENCES payloads(id),
  FOREIGN KEY (target_detection_id) REFERENCES detections(id)
);

CREATE TABLE IF NOT EXISTS payload_authorizations (
  id CHAR(36) PRIMARY KEY, mission_payload_id CHAR(36) NOT NULL, requested_by CHAR(36) NOT NULL,
  decided_by CHAR(36), decision ENUM('PENDING','AUTHORIZED','REJECTED','EXPIRED') NOT NULL,
  ai_recommendation JSON NOT NULL, safety_evidence JSON NOT NULL, expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), decided_at DATETIME(3),
  FOREIGN KEY (mission_payload_id) REFERENCES mission_payloads(id), FOREIGN KEY (requested_by) REFERENCES users(id),
  FOREIGN KEY (decided_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS commands (
  id CHAR(36) PRIMARY KEY, mission_id VARCHAR(64) NOT NULL, actor_id CHAR(36) NOT NULL,
  type VARCHAR(48) NOT NULL, idempotency_key VARCHAR(128) NOT NULL UNIQUE,
  status ENUM('ACCEPTED','EXECUTING','SUCCEEDED','REJECTED','TIMED_OUT') NOT NULL,
  request JSON, result JSON, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), completed_at DATETIME(3),
  FOREIGN KEY (mission_id) REFERENCES missions(id), FOREIGN KEY (actor_id) REFERENCES users(id),
  INDEX idx_commands_mission_created (mission_id, created_at)
);

CREATE TABLE IF NOT EXISTS mission_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, mission_id VARCHAR(64) NOT NULL, actor_id CHAR(36),
  event_type VARCHAR(64) NOT NULL, payload JSON, occurred_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (mission_id) REFERENCES missions(id), INDEX idx_events_mission_time (mission_id, occurred_at)
);

CREATE TABLE IF NOT EXISTS geofences (
  id CHAR(36) PRIMARY KEY, mission_id VARCHAR(64) NOT NULL, name VARCHAR(120) NOT NULL,
  policy ENUM('ALLOW','DENY') NOT NULL, polygon JSON NOT NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (mission_id) REFERENCES missions(id)
);

CREATE TABLE IF NOT EXISTS system_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, level VARCHAR(16) NOT NULL, subsystem VARCHAR(64) NOT NULL,
  message TEXT NOT NULL, context JSON, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_logs_subsystem_time (subsystem, created_at)
);
