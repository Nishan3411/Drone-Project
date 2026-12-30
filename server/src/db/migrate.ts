import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";
import { env } from "../config/env";
import { localConnectionOptions } from "./local-connection";

const connection = await mysql.createConnection({
  ...localConnectionOptions,
  host: env.DB_HOST,
  port: env.DB_PORT,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  multipleStatements: true,
});
await connection.query(`CREATE DATABASE IF NOT EXISTS \`${env.DB_NAME.replaceAll("`", "")}\``);
await connection.query(`USE \`${env.DB_NAME.replaceAll("`", "")}\``);
const schema = await readFile(fileURLToPath(new URL("./schema.sql", import.meta.url)), "utf8");
await connection.query(schema);

const detectionColumns: Record<string, string> = {
  track_id: "VARCHAR(64)",
  activity: "VARCHAR(40)",
  source: "VARCHAR(24)",
  simulated_location: "BOOLEAN NOT NULL DEFAULT FALSE",
  operator_decision: "VARCHAR(40)",
  decided_by: "CHAR(36)",
  decided_at: "DATETIME(3)",
  model_class_id: "INT",
  model_class_name: "VARCHAR(64)",
  needs_review: "BOOLEAN NOT NULL DEFAULT FALSE",
  model_name: "VARCHAR(120)",
  model_hash: "VARCHAR(128)",
  evidence_reference: "VARCHAR(255)",
  frame_count: "INT UNSIGNED NOT NULL DEFAULT 1",
  verification_reason: "VARCHAR(500)",
  location_source: "VARCHAR(24) NOT NULL DEFAULT 'simulated'",
  accuracy_m: "DECIMAL(10,2)",
  location_captured_at: "DATETIME(3)",
  location_operator_confirmed: "BOOLEAN NOT NULL DEFAULT FALSE",
};
const droneColumns: Record<string, string> = {
  device_id: "VARCHAR(120)",
  provider: "VARCHAR(24) NOT NULL DEFAULT 'live'",
  connection_status: "VARCHAR(24) NOT NULL DEFAULT 'DISCONNECTED'",
  last_heartbeat: "DATETIME(3)",
  last_telemetry: "DATETIME(3)",
  battery: "DECIMAL(5,2)",
  latitude: "DECIMAL(10,7)",
  longitude: "DECIMAL(10,7)",
  altitude: "DECIMAL(8,2)",
  heading: "DECIMAL(6,2)",
  speed: "DECIMAL(8,2)",
  last_sequence: "BIGINT",
  updated_at: "DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)",
};
for (const [column, definition] of Object.entries(droneColumns)) {
  const [rows] = await connection.query<mysql.RowDataPacket[]>(
    "SELECT 1 FROM information_schema.columns WHERE table_schema=? AND table_name='drones' AND column_name=? LIMIT 1",
    [env.DB_NAME, column],
  );
  if (rows.length === 0)
    await connection.query(`ALTER TABLE drones ADD COLUMN \`${column}\` ${definition}`);
}
await connection.query("UPDATE drones SET device_id=id WHERE device_id IS NULL");
for (const [column, definition] of Object.entries({
  sequence_no: "BIGINT",
  flight_state: "VARCHAR(32)",
  gps_accuracy_m: "DECIMAL(8,2)",
})) {
  const [rows] = await connection.query<mysql.RowDataPacket[]>(
    "SELECT 1 FROM information_schema.columns WHERE table_schema=? AND table_name='telemetry' AND column_name=? LIMIT 1",
    [env.DB_NAME, column],
  );
  if (rows.length === 0)
    await connection.query(`ALTER TABLE telemetry ADD COLUMN \`${column}\` ${definition}`);
}
const userColumns: Record<string, string> = {
  status:
    "ENUM('PENDING_VERIFICATION','PENDING_APPROVAL','ACTIVE','DISABLED','LOCKED') NOT NULL DEFAULT 'PENDING_VERIFICATION'",
  last_login_at: "DATETIME(3)",
  email_verified_at: "DATETIME(3)",
  must_change_password: "BOOLEAN NOT NULL DEFAULT TRUE",
  created_by: "CHAR(36)",
  requested_role: "ENUM('operator','commander')",
};
for (const [column, definition] of Object.entries(userColumns)) {
  const [rows] = await connection.query<mysql.RowDataPacket[]>(
    "SELECT 1 FROM information_schema.columns WHERE table_schema=? AND table_name='users' AND column_name=? LIMIT 1",
    [env.DB_NAME, column],
  );
  if (rows.length === 0)
    await connection.query(`ALTER TABLE users ADD COLUMN \`${column}\` ${definition}`);
}
// The history keeps 'observer' so that older records stay as they were.
await connection.query(
  "ALTER TABLE audit_events MODIFY role ENUM('unassigned','observer','operator','commander','admin') NULL",
);
await connection.query(
  "UPDATE users SET status='PENDING_VERIFICATION' WHERE status='PENDING_VERIFICATION'",
);
await connection.query(
  "ALTER TABLE users MODIFY status ENUM('PENDING_VERIFICATION','PENDING_APPROVAL','ACTIVE','DISABLED','LOCKED','PENDING_EMAIL_VERIFICATION','EMAIL_VERIFIED','SUSPENDED') NOT NULL DEFAULT 'PENDING_EMAIL_VERIFICATION'",
);
await connection.query(
  "UPDATE users SET status='PENDING_EMAIL_VERIFICATION' WHERE status='PENDING_VERIFICATION'",
);
await connection.query("UPDATE users SET status='EMAIL_VERIFIED' WHERE status='PENDING_APPROVAL'");
await connection.query(
  "ALTER TABLE users MODIFY status ENUM('PENDING_EMAIL_VERIFICATION','EMAIL_VERIFIED','ACTIVE','SUSPENDED','DISABLED','LOCKED') NOT NULL DEFAULT 'PENDING_EMAIL_VERIFICATION'",
);
// The observer role was removed. Its demo account goes; anyone else who had the role waits for an
// administrator to give them a new one, so nobody gains rights by accident.
await connection.query(
  "ALTER TABLE users MODIFY role ENUM('unassigned','observer','operator','commander','admin') NOT NULL DEFAULT 'unassigned'",
);
await connection.query("DELETE FROM users WHERE id='OBS-101' AND email='observer@aegis.local'");
await connection.query(
  "UPDATE users SET status=IF(status='ACTIVE','EMAIL_VERIFIED',status), role='unassigned' WHERE role='observer'",
);
await connection.query("UPDATE users SET requested_role=NULL WHERE requested_role='observer'");
await connection.query(
  "ALTER TABLE users MODIFY role ENUM('unassigned','operator','commander','admin') NOT NULL DEFAULT 'unassigned'",
);
await connection.query("ALTER TABLE users MODIFY requested_role ENUM('operator','commander')");
for (const [column, definition] of Object.entries({
  attempt_count: "SMALLINT UNSIGNED NOT NULL DEFAULT 0",
  last_attempt_at: "DATETIME(3)",
})) {
  const [rows] = await connection.query<mysql.RowDataPacket[]>(
    "SELECT 1 FROM information_schema.columns WHERE table_schema=? AND table_name='auth_challenges' AND column_name=? LIMIT 1",
    [env.DB_NAME, column],
  );
  if (rows.length === 0)
    await connection.query(`ALTER TABLE auth_challenges ADD COLUMN \`${column}\` ${definition}`);
}
for (const [column, definition] of Object.entries(detectionColumns)) {
  const [rows] = await connection.query<mysql.RowDataPacket[]>(
    "SELECT 1 FROM information_schema.columns WHERE table_schema=? AND table_name='detections' AND column_name=? LIMIT 1",
    [env.DB_NAME, column],
  );
  if (rows.length === 0)
    await connection.query(`ALTER TABLE detections ADD COLUMN \`${column}\` ${definition}`);
}
await connection.query("ALTER TABLE detections MODIFY model_version VARCHAR(160)");
const locationTables: Record<string, Record<string, string>> = {
  alerts: {
    location_source: "VARCHAR(24)",
    accuracy_m: "DECIMAL(10,2)",
    location_captured_at: "DATETIME(3)",
    location_operator_confirmed: "BOOLEAN NOT NULL DEFAULT FALSE",
  },
  rescue_supply_missions: {
    location_source: "VARCHAR(24) NOT NULL DEFAULT 'simulated'",
    accuracy_m: "DECIMAL(10,2)",
    location_captured_at: "DATETIME(3)",
    location_operator_confirmed: "BOOLEAN NOT NULL DEFAULT FALSE",
  },
};
for (const [table, columns] of Object.entries(locationTables)) {
  for (const [column, definition] of Object.entries(columns)) {
    const [rows] = await connection.query<mysql.RowDataPacket[]>(
      "SELECT 1 FROM information_schema.columns WHERE table_schema=? AND table_name=? AND column_name=? LIMIT 1",
      [env.DB_NAME, table, column],
    );
    if (rows.length === 0)
      await connection.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
  }
}
const alertLifecycleColumns: Record<string, string> = {
  detection_id: "VARCHAR(64)",
  target_id: "VARCHAR(64)",
  confidence: "DECIMAL(6,3)",
  activity: "VARCHAR(40)",
  assigned_to: "CHAR(36)",
  assigned_at: "DATETIME(3)",
  started_by: "CHAR(36)",
  started_at: "DATETIME(3)",
  resolved_by: "CHAR(36)",
  resolved_at: "DATETIME(3)",
  resolution_note: "VARCHAR(1000)",
  escalated_by: "CHAR(36)",
  escalated_at: "DATETIME(3)",
  escalation_reason: "VARCHAR(1000)",
  cancelled_by: "CHAR(36)",
  cancelled_at: "DATETIME(3)",
  cancellation_reason: "VARCHAR(1000)",
  created_by: "CHAR(36)",
  updated_at: "DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)",
};
for (const [column, definition] of Object.entries(alertLifecycleColumns)) {
  const [rows] = await connection.query<mysql.RowDataPacket[]>(
    "SELECT 1 FROM information_schema.columns WHERE table_schema=? AND table_name='alerts' AND column_name=? LIMIT 1",
    [env.DB_NAME, column],
  );
  if (rows.length === 0)
    await connection.query(`ALTER TABLE alerts ADD COLUMN \`${column}\` ${definition}`);
}
await connection.query("UPDATE alerts SET status='CREATED' WHERE status='ACTIVE'");
const missionLifecycleColumns: Record<string, string> = {
  alert_id: "VARCHAR(64)",
  detection_id: "VARCHAR(64)",
  target_id: "VARCHAR(64)",
  priority: "VARCHAR(16) NOT NULL DEFAULT 'HIGH'",
  created_by: "CHAR(36)",
  assigned_to: "CHAR(36)",
  authorized_by: "CHAR(36)",
  authorized_at: "DATETIME(3)",
  dispatched_at: "DATETIME(3)",
  completed_at: "DATETIME(3)",
  failed_at: "DATETIME(3)",
  cancelled_at: "DATETIME(3)",
  failure_reason: "TEXT",
  cancellation_reason: "TEXT",
  route_validation_status: "VARCHAR(32)",
  route_validation_detail: "JSON",
  route_validated_at: "DATETIME(3)",
  version: "INT NOT NULL DEFAULT 1",
  updated_at: "DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)",
};
for (const [column, definition] of Object.entries(missionLifecycleColumns)) {
  const [rows] = await connection.query<mysql.RowDataPacket[]>(
    "SELECT 1 FROM information_schema.columns WHERE table_schema=? AND table_name='missions' AND column_name=? LIMIT 1",
    [env.DB_NAME, column],
  );
  if (rows.length === 0)
    await connection.query(`ALTER TABLE missions ADD COLUMN \`${column}\` ${definition}`);
}
for (const [column, definition] of Object.entries({
  created_at: "DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)",
  updated_at: "DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)",
})) {
  const [rows] = await connection.query<mysql.RowDataPacket[]>(
    "SELECT 1 FROM information_schema.columns WHERE table_schema=? AND table_name='waypoints' AND column_name=? LIMIT 1",
    [env.DB_NAME, column],
  );
  if (rows.length === 0)
    await connection.query(`ALTER TABLE waypoints ADD COLUMN \`${column}\` ${definition}`);
}
await connection.query("ALTER TABLE missions MODIFY status VARCHAR(32) NOT NULL DEFAULT 'DRAFT'");
await connection.query(
  "UPDATE missions SET status=CASE status WHEN 'PLANNED' THEN 'DRAFT' WHEN 'PREFLIGHT' THEN 'PENDING' WHEN 'ACTIVE' THEN 'IN_PROGRESS' WHEN 'ABORTED' THEN 'CANCELLED' WHEN 'PAUSED' THEN 'FAILED' WHEN 'RTH' THEN 'FAILED' ELSE status END",
);
await connection.query(
  "ALTER TABLE rescue_supply_missions MODIFY status ENUM('PLANNED','PENDING','AUTHORIZED','DISPATCHED','DELIVERED','FAILED','CANCELLED') NOT NULL DEFAULT 'PENDING'",
);
await connection.query("UPDATE rescue_supply_missions SET status='PENDING' WHERE status='PLANNED'");
await connection.query(
  "ALTER TABLE rescue_supply_missions MODIFY status ENUM('PENDING','AUTHORIZED','DISPATCHED','DELIVERED','FAILED','CANCELLED') NOT NULL DEFAULT 'PENDING'",
);

// Account deletion removes authentication data but preserves immutable mission and
// safety history. Operational actor references therefore become nullable and use
// SET NULL instead of cascading operational records.
const retainedUserReferences = [
  ["system_settings", "updated_by"],
  ["missions", "commander_id"],
  ["detections", "decided_by"],
  ["alerts", "acknowledged_by"],
  ["alerts", "assigned_to"],
  ["payload_authorizations", "requested_by"],
  ["payload_authorizations", "decided_by"],
  ["commands", "actor_id"],
  ["rescue_supply_missions", "created_by"],
] as const;
for (const [table, column] of retainedUserReferences) {
  const [columns] = await connection.query<mysql.RowDataPacket[]>(
    "SELECT 1 FROM information_schema.columns WHERE table_schema=? AND table_name=? AND column_name=? LIMIT 1",
    [env.DB_NAME, table, column],
  );
  if (columns.length === 0) continue;
  const [constraints] = await connection.query<mysql.RowDataPacket[]>(
    `SELECT constraint_name AS constraintName FROM information_schema.key_column_usage
     WHERE table_schema=? AND table_name=? AND column_name=? AND referenced_table_name='users'`,
    [env.DB_NAME, table, column],
  );
  for (const row of constraints)
    await connection.query(
      `ALTER TABLE \`${table}\` DROP FOREIGN KEY \`${String(row.constraintName).replaceAll("`", "")}\``,
    );
  await connection.query(`ALTER TABLE \`${table}\` MODIFY \`${column}\` CHAR(36) NULL`);
  await connection.query(
    `ALTER TABLE \`${table}\` ADD CONSTRAINT \`fk_${table}_${column}_user\` FOREIGN KEY (\`${column}\`) REFERENCES users(id) ON DELETE SET NULL`,
  );
}
const supplyColumns: Record<string, string> = {
  payload_name: "VARCHAR(120) NOT NULL DEFAULT 'Emergency Supply'",
  quantity: "INT UNSIGNED NOT NULL DEFAULT 1",
  unit_weight_kg: "DECIMAL(7,3) NOT NULL DEFAULT 1",
  total_weight_kg: "DECIMAL(7,3) NOT NULL DEFAULT 1",
  capacity_kg: "DECIMAL(7,3) NOT NULL DEFAULT 10",
  authorized_by: "CHAR(36)",
  authorized_at: "DATETIME(3)",
  authorization_expires_at: "DATETIME(3)",
  dispatched_at: "DATETIME(3)",
  failure_reason: "VARCHAR(500)",
};
for (const [column, definition] of Object.entries(supplyColumns)) {
  const [rows] = await connection.query<mysql.RowDataPacket[]>(
    "SELECT 1 FROM information_schema.columns WHERE table_schema=? AND table_name='rescue_supply_missions' AND column_name=? LIMIT 1",
    [env.DB_NAME, column],
  );
  if (rows.length === 0)
    await connection.query(
      `ALTER TABLE rescue_supply_missions ADD COLUMN \`${column}\` ${definition}`,
    );
}
await connection.end();
console.log(`Database ${env.DB_NAME} migrated successfully`);
