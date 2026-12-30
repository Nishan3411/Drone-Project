import mysql from "mysql2/promise";
import { env } from "../config/env";
import { localConnectionOptions } from "./local-connection";

export const db = mysql.createPool({
  ...localConnectionOptions,
  host: env.DB_HOST,
  port: env.DB_PORT,
  database: env.DB_NAME,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  connectionLimit: 10,
  enableKeepAlive: true,
  decimalNumbers: true,
});

export async function databaseHealth() {
  try {
    await db.query("SELECT 1");
    return { status: "connected" as const };
  } catch (error) {
    return {
      status: "unavailable" as const,
      message: error instanceof Error ? error.message : "Unknown database error",
    };
  }
}
