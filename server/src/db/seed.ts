import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { db } from "./mysql";

const passwordHash = await hash("AegisDemo!2026", 12);
await db.execute(
  "INSERT INTO users (id,email,password_hash,display_name,role) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE display_name=VALUES(display_name)",
  ["OPS-114", "commander@aegis.local", passwordHash, "Cpt. R. Deshmukh", "commander"],
);
await db.execute(
  "INSERT INTO drones (id,name,model,firmware,status) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE status=VALUES(status)",
  ["AEGIS-D01", "Aegis One", "SIH Prototype", "AEGIS-FC 4.2.1", "CONNECTED"],
);
await db.execute(
  "INSERT INTO missions (id,drone_id,commander_id,name,type,operation_area,status,started_at) VALUES (?,?,?,?,?,?,?,NOW(3)) ON DUPLICATE KEY UPDATE status=VALUES(status)",
  [
    "AG-2026-042",
    "AEGIS-D01",
    "OPS-114",
    "Medical Delivery Sortie",
    "Emergency Medical Delivery",
    "Ahmedabad Sector 07",
    "ACTIVE",
  ],
);
await db.execute(
  "INSERT INTO payloads (id,name,type,weight_kg,reusable) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE name=VALUES(name)",
  ["PL-01", "MEDICAL KIT #01", "Trauma / Emergency", 1.8, false],
);
await db.execute(
  "INSERT IGNORE INTO mission_events (mission_id,actor_id,event_type,payload) VALUES (?,?,?,?)",
  ["AG-2026-042", "OPS-114", "DEMO_SEEDED", JSON.stringify({ seedId: randomUUID() })],
);
await db.end();
console.log("Aegis demo data seeded; demo login: commander@aegis.local / AegisDemo!2026");
