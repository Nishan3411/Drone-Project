import type { Pool, RowDataPacket } from "mysql2/promise";
import type { Role } from "../store/demo-store";

interface UserRow extends RowDataPacket {
  id: string;
  email: string;
  passwordHash: string;
  displayName: string;
  role: Role;
  status:
    | "PENDING_EMAIL_VERIFICATION"
    | "EMAIL_VERIFIED"
    | "ACTIVE"
    | "SUSPENDED"
    | "DISABLED"
    | "LOCKED";
  emailVerifiedAt: Date | null;
  mustChangePassword: boolean;
}

export class UserDeletionError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export class MySqlAuthRepository {
  constructor(private readonly pool: Pool) {}

  private normalizeUser(row: UserRow | undefined): UserRow | null {
    if (!row) return null;
    row.mustChangePassword = Boolean(row.mustChangePassword);
    return row;
  }

  async findUserByEmail(email: string) {
    const [rows] = await this.pool.execute<UserRow[]>(
      `SELECT id,email,password_hash AS passwordHash,display_name AS displayName,role,status,email_verified_at AS emailVerifiedAt,must_change_password AS mustChangePassword
       FROM users WHERE email=? LIMIT 1`,
      [email],
    );
    return this.normalizeUser(rows[0]);
  }

  async findUserById(id: string) {
    const [rows] = await this.pool.execute<UserRow[]>(
      `SELECT id,email,password_hash AS passwordHash,display_name AS displayName,role,status,email_verified_at AS emailVerifiedAt,must_change_password AS mustChangePassword
       FROM users WHERE id=? LIMIT 1`,
      [id],
    );
    return this.normalizeUser(rows[0]);
  }

  async createUser(record: {
    id: string;
    email: string;
    displayName: string;
    passwordHash: string;
    /** The administrator who made the account; absent when the person signed up themselves. */
    createdBy?: string;
    requestedRole?: "observer" | "operator" | "commander";
  }) {
    await this.pool.execute(
      `INSERT INTO users (id,email,password_hash,display_name,role,status,must_change_password,created_by,requested_role)
       VALUES (?,?,?,?,'unassigned','PENDING_EMAIL_VERIFICATION',?,?,?)`,
      [
        record.id,
        record.email,
        record.passwordHash,
        record.displayName,
        // Only a password someone else chose has to be replaced.
        record.createdBy !== undefined,
        record.createdBy ?? null,
        record.requestedRole ?? null,
      ],
    );
    const user = await this.findUserById(record.id);
    if (!user) throw new Error("USER_CREATE_FAILED");
    return user;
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

  async deleteChallenge(id: string) {
    await this.pool.execute("DELETE FROM auth_challenges WHERE id=? AND consumed_at IS NULL", [id]);
  }

  async verifyChallenge(userId: string, purpose: string, secretHash: string, maxAttempts: number) {
    // Row lock serialises concurrent guesses so the attempt limit cannot be raced past.
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute<RowDataPacket[]>(
        `SELECT id,secret_hash AS secretHash,expires_at AS expiresAt,attempt_count AS attemptCount
         FROM auth_challenges WHERE user_id=? AND purpose=? AND consumed_at IS NULL
         ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [userId, purpose],
      );
      const challenge = rows[0];
      let result: "INVALID" | "EXPIRED" | "LOCKED" | "VERIFIED";
      if (!challenge) result = "INVALID";
      else if (new Date(challenge.expiresAt).getTime() <= Date.now()) result = "EXPIRED";
      else if (Number(challenge.attemptCount) >= maxAttempts) result = "LOCKED";
      else if (challenge.secretHash !== secretHash) {
        await connection.execute(
          "UPDATE auth_challenges SET attempt_count=attempt_count+1,last_attempt_at=NOW(3) WHERE id=?",
          [challenge.id],
        );
        result = Number(challenge.attemptCount) + 1 >= maxAttempts ? "LOCKED" : "INVALID";
      } else {
        await connection.execute(
          "UPDATE auth_challenges SET consumed_at=NOW(3) WHERE id=? AND consumed_at IS NULL",
          [challenge.id],
        );
        result = "VERIFIED";
      }
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async verifyEmailChallenge(userId: string, secretHash: string, maxAttempts: number) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute<RowDataPacket[]>(
        `SELECT id,secret_hash AS secretHash,expires_at AS expiresAt,attempt_count AS attemptCount
         FROM auth_challenges WHERE user_id=? AND purpose='EMAIL_VERIFICATION' AND consumed_at IS NULL
         ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [userId],
      );
      const challenge = rows[0];
      if (!challenge) {
        await connection.rollback();
        return "INVALID" as const;
      }
      if (new Date(challenge.expiresAt).getTime() <= Date.now()) {
        await connection.rollback();
        return "EXPIRED" as const;
      }
      if (Number(challenge.attemptCount) >= maxAttempts) {
        await connection.rollback();
        return "LOCKED" as const;
      }
      if (challenge.secretHash !== secretHash) {
        await connection.execute(
          "UPDATE auth_challenges SET attempt_count=attempt_count+1,last_attempt_at=NOW(3) WHERE id=?",
          [challenge.id],
        );
        await connection.commit();
        return Number(challenge.attemptCount) + 1 >= maxAttempts
          ? ("LOCKED" as const)
          : ("INVALID" as const);
      }
      await connection.execute(
        "UPDATE auth_challenges SET consumed_at=NOW(3),attempt_count=0 WHERE id=?",
        [challenge.id],
      );
      const [updated] = await connection.execute<import("mysql2/promise").ResultSetHeader>(
        "UPDATE users SET email_verified_at=NOW(3),status='EMAIL_VERIFIED' WHERE id=? AND status='PENDING_EMAIL_VERIFICATION'",
        [userId],
      );
      if (updated.affectedRows !== 1) {
        await connection.rollback();
        return "ALREADY_VERIFIED" as const;
      }
      await connection.commit();
      return "VERIFIED" as const;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async challengeCountSince(userId: string, purpose: string, since: Date) {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      "SELECT COUNT(*) AS count FROM auth_challenges WHERE user_id=? AND purpose=? AND created_at>=?",
      [userId, purpose, since],
    );
    return Number(rows[0]?.count ?? 0);
  }

  async updatePassword(userId: string, passwordHash: string) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute(
        "UPDATE users SET password_hash=?,must_change_password=FALSE WHERE id=?",
        [passwordHash, userId],
      );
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
      `SELECT 1 FROM auth_sessions s JOIN users u ON u.id=s.user_id
       WHERE s.id=? AND s.user_id=? AND s.revoked_at IS NULL AND s.expires_at>NOW(3) AND u.status='ACTIVE' LIMIT 1`,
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
      "SELECT id,email,display_name AS displayName,role,status,created_at AS createdAt,updated_at AS updatedAt,last_login_at AS lastLoginAt,email_verified_at AS emailVerifiedAt,requested_role AS requestedRole FROM users ORDER BY created_at DESC",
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
    status:
      | "PENDING_EMAIL_VERIFICATION"
      | "EMAIL_VERIFIED"
      | "ACTIVE"
      | "SUSPENDED"
      | "DISABLED"
      | "LOCKED",
  ) {
    await this.pool.execute("UPDATE users SET role=?,status=? WHERE id=?", [role, status, id]);
    // Signing out now means a later reactivation cannot revive an old session.
    if (status !== "ACTIVE")
      await this.pool.execute(
        "UPDATE auth_sessions SET revoked_at=NOW(3) WHERE user_id=? AND revoked_at IS NULL",
        [id],
      );
  }

  async deleteSuspendedUser(userId: string, deletedBy: string) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute<UserRow[]>(
        `SELECT id,role,status FROM users WHERE id=? LIMIT 1 FOR UPDATE`,
        [userId],
      );
      const target = rows[0];
      if (!target) throw new UserDeletionError(404, "USER_NOT_FOUND", "User account was not found");
      if (target.id === deletedBy)
        throw new UserDeletionError(
          403,
          "SELF_DELETE_NOT_ALLOWED",
          "Administrators cannot delete themselves",
        );
      if (target.status !== "SUSPENDED")
        throw new UserDeletionError(
          409,
          "USER_MUST_BE_SUSPENDED",
          "Only suspended users can be permanently deleted",
        );

      const deletedAt = new Date();
      await connection.execute(
        `INSERT INTO audit_events (user_id,role,action,target_id,result,metadata,occurred_at)
         VALUES (?,'admin','USER_DELETED',?,'SUCCESS',?,?)`,
        [
          deletedBy,
          target.id,
          JSON.stringify({
            deletedUserId: target.id,
            deletedUserRole: target.role,
            previousStatus: target.status,
            deletedBy,
            deletedAt: deletedAt.toISOString(),
            retention: "AUTH_DATA_DELETED_OPERATIONAL_HISTORY_PRESERVED",
          }),
          deletedAt,
        ],
      );

      // Private/account-owned data is removed. Membership is access-control state,
      // not historical mission evidence.
      await connection.execute("DELETE FROM auth_sessions WHERE user_id=?", [target.id]);
      await connection.execute("DELETE FROM auth_challenges WHERE user_id=?", [target.id]);
      await connection.execute("DELETE FROM mission_members WHERE user_id=?", [target.id]);

      // Retain operational rows while removing live account relationships.
      const retainedReferences = [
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
      for (const [table, column] of retainedReferences)
        await connection.execute(
          `UPDATE \`${table}\` SET \`${column}\`=NULL WHERE \`${column}\`=?`,
          [target.id],
        );

      const [result] = await connection.execute<import("mysql2/promise").ResultSetHeader>(
        "DELETE FROM users WHERE id=? AND status='SUSPENDED'",
        [target.id],
      );
      if (result.affectedRows !== 1)
        throw new UserDeletionError(
          409,
          "USER_DELETE_CONFLICT",
          "User was already changed or deleted",
        );
      await connection.commit();
      return { userId: target.id, deletedAt: deletedAt.toISOString() };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async activateWithRole(id: string, role: "observer" | "operator" | "commander") {
    const [result] = await this.pool.execute<import("mysql2/promise").ResultSetHeader>(
      "UPDATE users SET role=?,status='ACTIVE' WHERE id=? AND email_verified_at IS NOT NULL AND status IN ('EMAIL_VERIFIED','SUSPENDED','DISABLED')",
      [role, id],
    );
    return result.affectedRows === 1;
  }

  async updateSetting(key: string, value: unknown, actorId: string) {
    await this.pool.execute(
      "INSERT INTO system_settings (setting_key,setting_value,updated_by) VALUES (?,?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value),updated_by=VALUES(updated_by)",
      [key, JSON.stringify(value), actorId],
    );
  }
}
