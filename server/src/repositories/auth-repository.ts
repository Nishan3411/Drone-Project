import type { Pool, RowDataPacket } from "mysql2/promise";
import type { Role } from "../store/demo-store";

interface UserRow extends RowDataPacket {
  id: string;
  email: string;
  passwordHash: string;
  displayName: string;
  role: Role;
  status: "ACTIVE" | "DISABLED" | "LOCKED";
}

export class MySqlAuthRepository {
  constructor(private readonly pool: Pool) {}

  async findUserByEmail(email: string) {
    const [rows] = await this.pool.execute<UserRow[]>(
      `SELECT id,email,password_hash AS passwordHash,display_name AS displayName,role,status
       FROM users WHERE email=? LIMIT 1`,
      [email],
    );
    return rows[0] ?? null;
  }

  async createSession(id: string, userId: string, expiresAt: Date) {
    await this.pool.execute("INSERT INTO auth_sessions (id,user_id,expires_at) VALUES (?,?,?)", [
      id,
      userId,
      expiresAt,
    ]);
    await this.pool.execute("UPDATE users SET last_login_at=NOW(3) WHERE id=?", [userId]);
  }

  async sessionIsActive(id: string, userId: string) {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      "SELECT 1 FROM auth_sessions WHERE id=? AND user_id=? AND revoked_at IS NULL AND expires_at>NOW(3) LIMIT 1",
      [id, userId],
    );
    return rows.length === 1;
  }

  async revokeSession(id: string, userId: string) {
    await this.pool.execute(
      "UPDATE auth_sessions SET revoked_at=NOW(3) WHERE id=? AND user_id=? AND revoked_at IS NULL",
      [id, userId],
    );
  }

  async audit(record: {
    userId?: string;
    role?: Role;
    action: string;
    missionId?: string;
    targetId?: string;
    result: "SUCCESS" | "DENIED" | "FAILED";
    metadata?: unknown;
  }) {
    await this.pool.execute(
      `INSERT INTO audit_events
       (user_id,role,action,mission_id,target_id,result,metadata)
       VALUES (?,?,?,?,?,?,?)`,
      [
        record.userId ?? null,
        record.role ?? null,
        record.action,
        record.missionId ?? null,
        record.targetId ?? null,
        record.result,
        JSON.stringify(record.metadata ?? {}),
      ],
    );
  }

  async listUsers() {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      "SELECT id,email,display_name AS displayName,role,status,created_at AS createdAt,updated_at AS updatedAt,last_login_at AS lastLoginAt FROM users ORDER BY display_name",
    );
    return rows;
  }

  async listAuditEvents(limit = 200) {
    const safeLimit = Math.max(1, Math.min(500, Math.trunc(limit)));
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id,user_id AS userId,role,action,result,mission_id AS missionId,
              target_id AS targetId,metadata,occurred_at AS occurredAt
       FROM audit_events ORDER BY occurred_at DESC LIMIT ${safeLimit}`,
    );
    return rows;
  }

  async updateUser(id: string, role: Role, status: "ACTIVE" | "DISABLED" | "LOCKED") {
    await this.pool.execute("UPDATE users SET role=?,status=? WHERE id=?", [role, status, id]);
  }

  async updateSetting(key: string, value: unknown, actorId: string) {
    await this.pool.execute(
      "INSERT INTO system_settings (setting_key,setting_value,updated_by) VALUES (?,?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value),updated_by=VALUES(updated_by)",
      [key, JSON.stringify(value), actorId],
    );
  }
}
