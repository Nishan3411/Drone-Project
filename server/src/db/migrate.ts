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
await connection.end();
console.log(`Database ${env.DB_NAME} migrated successfully`);
