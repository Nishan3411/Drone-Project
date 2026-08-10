import { randomUUID } from "node:crypto";
import type { Pool, RowDataPacket } from "mysql2/promise";
import type { DroneTelemetry } from "../services/drone-provider";

export class MySqlDroneRepository {
  constructor(private readonly pool: Pool) {}
  async ensureSimulator(deviceId: string) {
    await this.pool.execute(
      `INSERT INTO drones (id,name,device_id,provider,status,connection_status,model,firmware) VALUES (?,?,?,'simulator','AVAILABLE','DISCONNECTED','APPLICATION-LEVEL SIMULATOR','1.0') ON DUPLICATE KEY UPDATE provider='simulator',name=VALUES(name)`,
      [deviceId, "SIH Application Simulator", deviceId],
    );
    return this.get(deviceId);
  }
  async get(deviceId: string) {
    const [r] = await this.pool.execute<RowDataPacket[]>(
      "SELECT id,name,device_id AS deviceId,provider,status,connection_status AS connectionStatus,last_heartbeat AS lastHeartbeat,last_telemetry AS lastTelemetry,battery,latitude,longitude,altitude,heading,speed,last_sequence AS lastSequence,model,firmware FROM drones WHERE device_id=? LIMIT 1",
      [deviceId],
    );
    return r[0] ?? null;
  }
  async list() {
    const [r] = await this.pool.query<RowDataPacket[]>(
      "SELECT id,name,device_id AS deviceId,provider,status,connection_status AS connectionStatus,last_heartbeat AS lastHeartbeat,last_telemetry AS lastTelemetry,battery,latitude,longitude,altitude,heading,speed,last_sequence AS lastSequence,model,firmware FROM drones ORDER BY created_at",
    );
    return r;
  }
  async connection(deviceId: string, status: string) {
    await this.pool.execute(
      "UPDATE drones SET connection_status=?,last_heartbeat=IF(?='CONNECTED',NOW(3),last_heartbeat) WHERE device_id=?",
      [status, status, deviceId],
    );
  }
  async acceptTelemetry(t: DroneTelemetry, persist: boolean) {
    const c = await this.pool.getConnection();
    try {
      await c.beginTransaction();
      const [r] = await c.execute<RowDataPacket[]>(
        "SELECT last_sequence AS lastSequence,last_telemetry AS lastTelemetry FROM drones WHERE device_id=? FOR UPDATE",
        [t.deviceId],
      );
      const d = r[0];
      if (!d)
        throw Object.assign(new Error("Unknown device"), {
          code: "DEVICE_NOT_AUTHENTICATED",
          status: 401,
        });
      if (d.lastSequence != null && t.sequence <= Number(d.lastSequence))
        throw Object.assign(new Error("Duplicate or replayed telemetry"), {
          code: "TELEMETRY_REPLAY",
          status: 409,
        });
      if (Math.abs(Date.now() - new Date(t.timestamp).getTime()) > 30_000)
        throw Object.assign(new Error("Telemetry timestamp outside allowed window"), {
          code: "TELEMETRY_TIMESTAMP_INVALID",
          status: 422,
        });
      const recordedAt = new Date(t.timestamp);
      await c.execute(
        "UPDATE drones SET connection_status='CONNECTED',last_heartbeat=?,last_telemetry=?,battery=?,latitude=?,longitude=?,altitude=?,heading=?,speed=?,last_sequence=? WHERE device_id=?",
        [
          recordedAt,
          recordedAt,
          t.battery,
          t.latitude,
          t.longitude,
          t.altitude,
          t.heading,
          t.speed,
          t.sequence,
          t.deviceId,
        ],
      );
      if (persist)
        await c.execute(
          "INSERT INTO telemetry (mission_id,drone_id,recorded_at,latitude,longitude,altitude_m,speed_mps,heading_deg,battery_pct,sequence_no,flight_state,gps_accuracy_m) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
          [
            t.missionId,
            t.deviceId,
            recordedAt,
            t.latitude,
            t.longitude,
            t.altitude,
            t.speed,
            t.heading,
            t.battery,
            t.sequence,
            t.flightState,
            t.gpsAccuracy,
          ],
        );
      await c.commit();
      return { gap: d.lastSequence != null && t.sequence > Number(d.lastSequence) + 1 };
    } catch (e) {
      await c.rollback();
      throw e;
    } finally {
      c.release();
    }
  }
  async createCommand(input: {
    deviceId: string;
    missionId?: string;
    requestedBy: string;
    command: string;
    payload?: unknown;
  }) {
    const id = randomUUID();
    await this.pool.execute(
      "INSERT INTO drone_commands (id,command_id,device_id,mission_id,requested_by,command,status,payload) VALUES (?,?,?,?,?,?,'REQUESTED',?)",
      [
        id,
        id,
        input.deviceId,
        input.missionId ?? null,
        input.requestedBy,
        input.command,
        JSON.stringify(input.payload ?? {}),
      ],
    );
    return id;
  }
  async commandStatus(id: string, status: string, error?: string) {
    const column =
      status === "SENT"
        ? "sent_at"
        : status === "ACKNOWLEDGED"
          ? "acknowledged_at"
          : ["COMPLETED", "FAILED", "TIMEOUT", "CANCELLED"].includes(status)
            ? "completed_at"
            : null;
    await this.pool.execute(
      `UPDATE drone_commands SET status=?,error=?${column ? `,${column}=NOW(3)` : ""} WHERE command_id=?`,
      [status, error ?? null, id],
    );
    return this.getCommand(id);
  }
  async getCommand(id: string) {
    const [r] = await this.pool.execute<RowDataPacket[]>(
      "SELECT command_id AS commandId,device_id AS deviceId,mission_id AS missionId,requested_by AS requestedBy,command,status,error,retry_count AS retryCount,created_at AS createdAt,sent_at AS sentAt,acknowledged_at AS acknowledgedAt,completed_at AS completedAt FROM drone_commands WHERE command_id=?",
      [id],
    );
    return r[0] ?? null;
  }
  async listCommands(missionId: string) {
    const [r] = await this.pool.execute<RowDataPacket[]>(
      "SELECT command_id AS commandId,device_id AS deviceId,mission_id AS missionId,requested_by AS requestedBy,command,status,error,retry_count AS retryCount,created_at AS createdAt,sent_at AS sentAt,acknowledged_at AS acknowledgedAt,completed_at AS completedAt FROM drone_commands WHERE mission_id=? ORDER BY created_at",
      [missionId],
    );
    return r;
  }
  async listTelemetry(missionId: string) {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT mission_id AS missionId,drone_id AS deviceId,recorded_at AS timestamp,
              latitude,longitude,altitude_m AS altitude,speed_mps AS speed,
              heading_deg AS heading,battery_pct AS battery,sequence_no AS sequence,
              flight_state AS flightState,gps_accuracy_m AS gpsAccuracy
       FROM telemetry WHERE mission_id=? ORDER BY sequence_no`,
      [missionId],
    );
    return rows;
  }
}
