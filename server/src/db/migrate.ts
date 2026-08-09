import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";
import { env } from "../config/env";

const connection = await mysql.createConnection({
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
  location_source: "VARCHAR(24) NOT NULL DEFAULT 'simulated'",
  accuracy_m: "DECIMAL(10,2)",
  location_captured_at: "DATETIME(3)",
  location_operator_confirmed: "BOOLEAN NOT NULL DEFAULT FALSE",
};
const userColumns: Record<string, string> = {
  status:
    "ENUM('PENDING_VERIFICATION','PENDING_APPROVAL','ACTIVE','DISABLED','LOCKED') NOT NULL DEFAULT 'PENDING_VERIFICATION'",
  last_login_at: "DATETIME(3)",
  email_verified_at: "DATETIME(3)",
};
for (const [column, definition] of Object.entries(userColumns)) {
  const [rows] = await connection.query<mysql.RowDataPacket[]>(
    "SELECT 1 FROM information_schema.columns WHERE table_schema=? AND table_name='users' AND column_name=? LIMIT 1",
    [env.DB_NAME, column],
  );
  if (rows.length === 0)
    await connection.query(`ALTER TABLE users ADD COLUMN \`${column}\` ${definition}`);
}
await connection.query(
  "ALTER TABLE users MODIFY status ENUM('PENDING_VERIFICATION','PENDING_APPROVAL','ACTIVE','DISABLED','LOCKED') NOT NULL DEFAULT 'PENDING_VERIFICATION'",
);
for (const [column, definition] of Object.entries(detectionColumns)) {
  const [rows] = await connection.query<mysql.RowDataPacket[]>(
    "SELECT 1 FROM information_schema.columns WHERE table_schema=? AND table_name='detections' AND column_name=? LIMIT 1",
    [env.DB_NAME, column],
  );
  if (rows.length === 0)
    await connection.query(`ALTER TABLE detections ADD COLUMN \`${column}\` ${definition}`);
}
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
await connection.query(
  "ALTER TABLE rescue_supply_missions MODIFY status ENUM('PLANNED','PENDING','AUTHORIZED','DISPATCHED','DELIVERED','FAILED','CANCELLED') NOT NULL DEFAULT 'PENDING'",
);
await connection.query("UPDATE rescue_supply_missions SET status='PENDING' WHERE status='PLANNED'");
await connection.query(
  "ALTER TABLE rescue_supply_missions MODIFY status ENUM('PENDING','AUTHORIZED','DISPATCHED','DELIVERED','FAILED','CANCELLED') NOT NULL DEFAULT 'PENDING'",
);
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
