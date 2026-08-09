import type { Pool, RowDataPacket } from "mysql2/promise";
import type { Role } from "../store/demo-store";

interface UserRow extends RowDataPacket {
  id: string;
  email: string;
  passwordHash: string;
  displayName: string;
  role: Role;
  status: "PENDING_VERIFICATION" | "PENDING_APPROVAL" | "ACTIVE" | "DISABLED" | "LOCKED";
  emailVerifiedAt: Date | null;
}

export class MySqlAuthRepository {
  constructor(private readonly pool: Pool) {}

  async findUserByEmail(email: string) {
    const [rows] = await this.pool.execute<UserRow[]>(
      `SELECT id,email,password_hash AS passwordHash,display_name AS displayName,role,status,email_verified_at AS emailVerifiedAt
       FROM users WHERE email=? LIMIT 1`,
      [email],
    );
    return rows[0] ?? null;
  }

  async findUserById(id: string) {
    const [rows] = await this.pool.execute<UserRow[]>(
      `SELECT id,email,password_hash AS passwordHash,display_name AS displayName,role,status,email_verified_at AS emailVerifiedAt
       FROM users WHERE id=? LIMIT 1`,
      [id],
    );
    return rows[0] ?? null;
  }

  async createUser(record: {
    id: string;
    email: string;
    displayName: string;
    passwordHash: string;
    role: Exclude<Role, "admin">;
  }) {
    await this.pool.execute(
      `INSERT INTO users (id,email,password_hash,display_name,role,status)
       VALUES (?,?,?,?,?,'PENDING_VERIFICATION')`,
      [record.id, record.email, record.passwordHash, record.displayName, record.role],
    );
    return this.findUserById(record.id);
  }

  async createChallenge(record: {
    id: string;
    userId: string;
    purpose: "EMAIL_VERIFICATION" | "PASSWORD_RESET";
    secretHash: string;
    expiresAt: Date;
  }) {
    await this.pool.execute(
      "UPDATE auth_challenges SET consumed_at=NOW(3) WHERE user_id=? AND purpose=? AND consumed_at IS NULL",
      [record.userId, record.purpose],
    );
    await this.pool.execute(
      "INSERT INTO auth_challenges (id,user_id,purpose,secret_hash,expires_at) VALUES (?,?,?,?,?)",
      [record.id, record.userId, record.purpose, record.secretHash, record.expiresAt],
    );
  }

  async consumeChallenge(userId: string, purpose: string, secretHash: string) {
    const [result] = await this.pool.execute<import("mysql2/promise").ResultSetHeader>(
      `UPDATE auth_challenges SET consumed_at=NOW(3)
       WHERE user_id=? AND purpose=? AND secret_hash=? AND consumed_at IS NULL AND expires_at>NOW(3)`,
      [userId, purpose, secretHash],
    );
    return result.affectedRows === 1;
  }

  async markEmailVerified(userId: string) {
    await this.pool.execute(
      "UPDATE users SET email_verified_at=NOW(3),status='PENDING_APPROVAL' WHERE id=? AND status='PENDING_VERIFICATION'",
      [userId],
    );
  }

  async updatePassword(userId: string, passwordHash: string) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute("UPDATE users SET password_hash=? WHERE id=?", [
        passwordHash,
        userId,
      ]);
      await connection.execute(
        "UPDATE auth_sessions SET revoked_at=NOW(3) WHERE user_id=? AND revoked_at IS NULL",
        [userId],
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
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
      "SELECT id,email,display_name AS displayName,role,status,created_at AS createdAt,updated_at AS updatedAt,last_login_at AS lastLoginAt,email_verified_at AS emailVerifiedAt FROM users ORDER BY created_at DESC",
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

  async updateUser(
    id: string,
    role: Role,
    status: "PENDING_VERIFICATION" | "PENDING_APPROVAL" | "ACTIVE" | "DISABLED" | "LOCKED",
  ) {
    await this.pool.execute("UPDATE users SET role=?,status=? WHERE id=?", [role, status, id]);
  }

  async updateSetting(key: string, value: unknown, actorId: string) {
    await this.pool.execute(
      "INSERT INTO system_settings (setting_key,setting_value,updated_by) VALUES (?,?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value),updated_by=VALUES(updated_by)",
      [key, JSON.stringify(value), actorId],
    );
  }
}
