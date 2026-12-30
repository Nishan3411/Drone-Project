CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  display_name VARCHAR(120) NOT NULL,
  role ENUM('unassigned','operator','commander','admin') NOT NULL DEFAULT 'unassigned',
  status ENUM('PENDING_EMAIL_VERIFICATION','EMAIL_VERIFIED','ACTIVE','SUSPENDED','DISABLED','LOCKED') NOT NULL DEFAULT 'PENDING_EMAIL_VERIFICATION',
  last_login_at DATETIME(3),
  email_verified_at DATETIME(3),
  must_change_password BOOLEAN NOT NULL DEFAULT TRUE,
  created_by CHAR(36),
  requested_role ENUM('operator','commander'),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
);

CREATE TABLE IF NOT EXISTS auth_challenges (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  purpose ENUM('EMAIL_VERIFICATION','PASSWORD_RESET') NOT NULL,
  secret_hash CHAR(64) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  consumed_at DATETIME(3),
  attempt_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  last_attempt_at DATETIME(3),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_auth_challenge_lookup (user_id,purpose,expires_at,consumed_at)
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_auth_sessions_user_active (user_id,revoked_at,expires_at)
);

CREATE TABLE IF NOT EXISTS audit_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id CHAR(36),
  -- 'observer' was removed as a role; it stays here so older history keeps its record.
  role ENUM('unassigned','observer','operator','commander','admin'),
  action VARCHAR(80) NOT NULL,
  mission_id VARCHAR(64),
  target_id VARCHAR(64),
  result ENUM('SUCCESS','DENIED','FAILED') NOT NULL,
  metadata JSON NOT NULL,
  occurred_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_audit_action_time (action,occurred_at),
  INDEX idx_audit_mission_time (mission_id,occurred_at)
);

CREATE TABLE IF NOT EXISTS system_settings (
  setting_key VARCHAR(120) PRIMARY KEY,
  setting_value JSON NOT NULL,
  updated_by CHAR(36),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS drones (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  device_id VARCHAR(120) NOT NULL UNIQUE, provider VARCHAR(24) NOT NULL,
  model VARCHAR(120), firmware VARCHAR(80), status VARCHAR(32) NOT NULL,
  connection_status VARCHAR(24) NOT NULL DEFAULT 'DISCONNECTED',
  last_heartbeat DATETIME(3), last_telemetry DATETIME(3), battery DECIMAL(5,2),
  latitude DECIMAL(10,7), longitude DECIMAL(10,7), altitude DECIMAL(8,2),
  heading DECIMAL(6,2), speed DECIMAL(8,2), last_sequence BIGINT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
);

CREATE TABLE IF NOT EXISTS missions (
  id VARCHAR(64) PRIMARY KEY,
  alert_id VARCHAR(64), detection_id VARCHAR(64), target_id VARCHAR(64),
  drone_id VARCHAR(64), commander_id CHAR(36), name VARCHAR(160) NOT NULL,
  type VARCHAR(80) NOT NULL, operation_area VARCHAR(160) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'DRAFT', priority VARCHAR(16) NOT NULL DEFAULT 'HIGH',
  created_by CHAR(36), assigned_to CHAR(36), authorized_by CHAR(36),
  authorized_at DATETIME(3), dispatched_at DATETIME(3), started_at DATETIME(3), completed_at DATETIME(3),
  failed_at DATETIME(3), cancelled_at DATETIME(3), failure_reason TEXT, cancellation_reason TEXT,
  route_validation_status VARCHAR(32), route_validation_detail JSON, route_validated_at DATETIME(3),
  version INT NOT NULL DEFAULT 1, updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  ended_at DATETIME(3), created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (drone_id) REFERENCES drones(id), FOREIGN KEY (commander_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_missions_status_created (status, created_at)
);

CREATE TABLE IF NOT EXISTS mission_members (
  mission_id VARCHAR(64) NOT NULL,
  user_id CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (mission_id,user_id),
  FOREIGN KEY (mission_id) REFERENCES missions(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS waypoints (
  id CHAR(36) PRIMARY KEY, mission_id VARCHAR(64) NOT NULL, sequence_no INT NOT NULL,
  name VARCHAR(120) NOT NULL, kind VARCHAR(32) NOT NULL, latitude DECIMAL(10,7) NOT NULL,
  longitude DECIMAL(10,7) NOT NULL, altitude_m DECIMAL(8,2) NOT NULL, status VARCHAR(24) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (mission_id) REFERENCES missions(id) ON DELETE CASCADE, UNIQUE KEY uq_waypoint_order (mission_id, sequence_no)
);

CREATE TABLE IF NOT EXISTS telemetry (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, mission_id VARCHAR(64) NOT NULL, drone_id VARCHAR(64) NOT NULL,
  recorded_at DATETIME(3) NOT NULL, latitude DECIMAL(10,7), longitude DECIMAL(10,7), altitude_m DECIMAL(8,2),
  speed_mps DECIMAL(8,2), vertical_speed_mps DECIMAL(8,2), heading_deg DECIMAL(6,2), battery_pct DECIMAL(5,2),
  signal_pct DECIMAL(5,2), satellites SMALLINT, sequence_no BIGINT, flight_state VARCHAR(32), gps_accuracy_m DECIMAL(8,2), payload JSON,
  FOREIGN KEY (mission_id) REFERENCES missions(id) ON DELETE CASCADE,
  INDEX idx_telemetry_mission_time (mission_id, recorded_at)
);

CREATE TABLE IF NOT EXISTS drone_commands (
  id CHAR(36) PRIMARY KEY, command_id CHAR(36) NOT NULL UNIQUE, device_id VARCHAR(120) NOT NULL,
  mission_id VARCHAR(64), requested_by CHAR(36) NOT NULL, command VARCHAR(40) NOT NULL,
  status VARCHAR(24) NOT NULL, payload JSON, error VARCHAR(500), retry_count INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), sent_at DATETIME(3),
  acknowledged_at DATETIME(3), completed_at DATETIME(3),
  INDEX idx_drone_commands_mission_time (mission_id,created_at), INDEX idx_drone_commands_status (status)
);

CREATE TABLE IF NOT EXISTS detections (
  id VARCHAR(64) PRIMARY KEY, mission_id VARCHAR(64) NOT NULL, class VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL, priority VARCHAR(16) NOT NULL, confidence DECIMAL(5,2) NOT NULL,
  latitude DECIMAL(10,7), longitude DECIMAL(10,7), first_seen_at DATETIME(3) NOT NULL, last_seen_at DATETIME(3) NOT NULL,
  bbox JSON, model_name VARCHAR(120), model_version VARCHAR(160), model_hash VARCHAR(128), evidence_reference VARCHAR(255),
  track_id VARCHAR(64), activity VARCHAR(40), source VARCHAR(24), frame_count INT UNSIGNED NOT NULL DEFAULT 1,
  model_class_id INT, model_class_name VARCHAR(64), needs_review BOOLEAN NOT NULL DEFAULT FALSE,
  simulated_location BOOLEAN NOT NULL DEFAULT FALSE, operator_decision VARCHAR(40),
  location_source VARCHAR(24) NOT NULL DEFAULT 'simulated', accuracy_m DECIMAL(10,2),
  location_captured_at DATETIME(3), location_operator_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  decided_by CHAR(36), decided_at DATETIME(3), verification_reason VARCHAR(500),
  FOREIGN KEY (mission_id) REFERENCES missions(id) ON DELETE CASCADE,
  FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_detection_mission_seen (mission_id, last_seen_at)
);

CREATE TABLE IF NOT EXISTS alerts (
  id VARCHAR(64) PRIMARY KEY, mission_id VARCHAR(64) NOT NULL, severity VARCHAR(16) NOT NULL,
  category VARCHAR(32) NOT NULL, title VARCHAR(160) NOT NULL, message TEXT NOT NULL,
  detection_id VARCHAR(64), target_id VARCHAR(64), latitude DECIMAL(10,7), longitude DECIMAL(10,7),
  confidence DECIMAL(6,3), activity VARCHAR(40), status VARCHAR(24) NOT NULL DEFAULT 'CREATED',
  location_source VARCHAR(24), accuracy_m DECIMAL(10,2), location_captured_at DATETIME(3),
  location_operator_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  acknowledged_by CHAR(36), acknowledged_at DATETIME(3), assigned_to CHAR(36), assigned_at DATETIME(3),
  started_by CHAR(36), started_at DATETIME(3), resolved_by CHAR(36), resolved_at DATETIME(3),
  resolution_note VARCHAR(1000), escalated_by CHAR(36), escalated_at DATETIME(3), escalation_reason VARCHAR(1000),
  cancelled_by CHAR(36), cancelled_at DATETIME(3), cancellation_reason VARCHAR(1000),
  created_by CHAR(36), created_at DATETIME(3) NOT NULL, updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (mission_id) REFERENCES missions(id) ON DELETE CASCADE, FOREIGN KEY (acknowledged_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (detection_id) REFERENCES detections(id), FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL,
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
  id CHAR(36) PRIMARY KEY, mission_payload_id CHAR(36) NOT NULL, requested_by CHAR(36),
  decided_by CHAR(36), decision ENUM('PENDING','AUTHORIZED','REJECTED','EXPIRED') NOT NULL,
  ai_recommendation JSON NOT NULL, safety_evidence JSON NOT NULL, expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), decided_at DATETIME(3),
  FOREIGN KEY (mission_payload_id) REFERENCES mission_payloads(id), FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS commands (
  id CHAR(36) PRIMARY KEY, mission_id VARCHAR(64) NOT NULL, actor_id CHAR(36),
  type VARCHAR(48) NOT NULL, idempotency_key VARCHAR(128) NOT NULL UNIQUE,
  status ENUM('ACCEPTED','EXECUTING','SUCCEEDED','REJECTED','TIMED_OUT') NOT NULL,
  request JSON, result JSON, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), completed_at DATETIME(3),
  FOREIGN KEY (mission_id) REFERENCES missions(id), FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL,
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

CREATE TABLE IF NOT EXISTS rescue_supply_missions (
  id CHAR(36) PRIMARY KEY,
  mission_id VARCHAR(64) NOT NULL,
  detection_id VARCHAR(64) NOT NULL,
  target_id VARCHAR(64) NOT NULL,
  payload_id VARCHAR(64) NOT NULL,
  payload_kind ENUM('food','medicine','rescue_kit') NOT NULL,
  payload_name VARCHAR(120) NOT NULL,
  quantity INT UNSIGNED NOT NULL,
  unit_weight_kg DECIMAL(7,3) NOT NULL,
  total_weight_kg DECIMAL(7,3) NOT NULL,
  capacity_kg DECIMAL(7,3) NOT NULL,
  status ENUM('PENDING','AUTHORIZED','DISPATCHED','DELIVERED','FAILED','CANCELLED') NOT NULL DEFAULT 'PENDING',
  latitude DECIMAL(10,7) NOT NULL,
  longitude DECIMAL(10,7) NOT NULL,
  simulated_location BOOLEAN NOT NULL DEFAULT TRUE,
  location_source VARCHAR(24) NOT NULL DEFAULT 'simulated',
  accuracy_m DECIMAL(10,2), location_captured_at DATETIME(3),
  location_operator_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  command_id CHAR(36),
  created_by CHAR(36),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  authorized_by CHAR(36),
  authorized_at DATETIME(3),
  authorization_expires_at DATETIME(3),
  dispatched_at DATETIME(3),
  delivered_at DATETIME(3),
  failure_reason VARCHAR(500),
  FOREIGN KEY (mission_id) REFERENCES missions(id),
  FOREIGN KEY (detection_id) REFERENCES detections(id),
  FOREIGN KEY (payload_id) REFERENCES payloads(id),
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_rescue_supply_mission_status (mission_id, status, created_at)
);

CREATE TABLE IF NOT EXISTS supply_delivery_evidence (
  id CHAR(36) PRIMARY KEY,
  supply_mission_id CHAR(36) NOT NULL UNIQUE,
  mission_id VARCHAR(64) NOT NULL,
  target_id VARCHAR(64) NOT NULL,
  payload_kind ENUM('food','medicine','rescue_kit') NOT NULL,
  payload_name VARCHAR(120) NOT NULL,
  quantity INT UNSIGNED NOT NULL,
  total_weight_kg DECIMAL(7,3) NOT NULL,
  operator_id CHAR(36) NOT NULL,
  authorizer_id CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  authorized_at DATETIME(3) NOT NULL,
  dispatched_at DATETIME(3) NOT NULL,
  delivered_at DATETIME(3) NOT NULL,
  final_status ENUM('DELIVERED','FAILED') NOT NULL,
  failure_reason VARCHAR(500),
  evidence JSON NOT NULL,
  FOREIGN KEY (supply_mission_id) REFERENCES rescue_supply_missions(id),
  FOREIGN KEY (mission_id) REFERENCES missions(id),
  INDEX idx_supply_evidence_mission_delivery (mission_id, delivered_at)
);

CREATE TABLE IF NOT EXISTS system_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, level VARCHAR(16) NOT NULL, subsystem VARCHAR(64) NOT NULL,
  message TEXT NOT NULL, context JSON, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_logs_subsystem_time (subsystem, created_at)
);
