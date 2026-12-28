import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { env } from "../config/env";
import { db } from "./mysql";

if (env.NODE_ENV === "production") {
  console.error("Refusing to seed demo accounts: NODE_ENV=production.");
  process.exit(1);
}

const seedPassword = process.env["SEED_PASSWORD"] || "AegisDemo!2026";
const passwordHash = await hash(seedPassword, 12);
for (const user of [
  ["OBS-101", "observer@aegis.local", "Anita Observer", "observer"],
  ["OPS-114", "operator@aegis.local", "Rahul Operator", "operator"],
  ["CMD-201", "commander@aegis.local", "Cpt. R. Deshmukh", "commander"],
  ["ADM-001", "admin@aegis.local", "System Administrator", "admin"],
] as const) {
  await db.execute(
    "INSERT INTO users (id,email,password_hash,display_name,role,status,must_change_password,email_verified_at) VALUES (?,?,?,?,?,'ACTIVE',FALSE,NOW(3)) ON DUPLICATE KEY UPDATE display_name=VALUES(display_name)",
    [user[0], user[1], passwordHash, user[2], user[3]],
  );
}
await db.execute(
  "INSERT INTO drones (id,name,device_id,provider,model,firmware,status) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE status=VALUES(status)",
  ["AEGIS-D01", "Aegis One", "AEGIS-D01", "demo", "SIH Prototype", "AEGIS-FC 4.2.1", "CONNECTED"],
);
await db.execute(
  "INSERT INTO missions (id,drone_id,commander_id,name,type,operation_area,status,started_at) VALUES (?,?,?,?,?,?,?,NOW(3)) ON DUPLICATE KEY UPDATE status=VALUES(status)",
  [
    "AG-2026-042",
    "AEGIS-D01",
    "CMD-201",
    "Medical Delivery Sortie",
    "Emergency Medical Delivery",
    "Ahmedabad Sector 07",
    "IN_PROGRESS",
  ],
);
for (const userId of ["OBS-101", "OPS-114", "CMD-201", "ADM-001"]) {
  await db.execute("INSERT IGNORE INTO mission_members (mission_id,user_id) VALUES (?,?)", [
    "AG-2026-042",
    userId,
  ]);
}
await db.execute(
  "INSERT INTO payloads (id,name,type,weight_kg,reusable) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE name=VALUES(name)",
  ["PL-01", "MEDICAL KIT #01", "Trauma / Emergency", 1.8, false],
);
await db.execute(
  "INSERT INTO payloads (id,name,type,weight_kg,reusable) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE name=VALUES(name)",
  ["PL-02", "FOOD & HYDRATION POD #04", "Food / Water / Electrolyte", 0.9, false],
);
await db.execute(
  "INSERT INTO payloads (id,name,type,weight_kg,reusable) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE name=VALUES(name)",
  ["PL-03", "RESCUE KIT #02", "Blanket / Light / Signalling", 1.4, false],
);
await db.execute(
  "INSERT IGNORE INTO mission_events (mission_id,actor_id,event_type,payload) VALUES (?,?,?,?)",
  ["AG-2026-042", "OPS-114", "DEMO_SEEDED", JSON.stringify({ seedId: randomUUID() })],
);
await db.end();
console.log(
  `Aegis demo data seeded; demo login: commander@aegis.local (password ${process.env["SEED_PASSWORD"] ? "from SEED_PASSWORD" : "is the documented demo default"})`,
);
