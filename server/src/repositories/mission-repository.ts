import type { Pool, RowDataPacket } from "mysql2/promise";

export interface MissionSummary {
  id: string;
  droneId: string | null;
  commanderId: string | null;
  name: string;
  type: string;
  operationArea: string;
  status: string;
  startedAt: Date | null;
  endedAt: Date | null;
}

export interface MissionRepository {
  list(): Promise<MissionSummary[]>;
  get(id: string): Promise<MissionSummary | null>;
  appendEvent(
    missionId: string,
    eventType: string,
    payload: unknown,
    actorId?: string,
  ): Promise<void>;
}

interface MissionRow extends RowDataPacket {
  id: string;
  drone_id: string | null;
  commander_id: string | null;
  name: string;
  type: string;
  operation_area: string;
  status: string;
  started_at: Date | null;
  ended_at: Date | null;
}

const mapMission = (row: MissionRow): MissionSummary => ({
  id: row.id,
  droneId: row.drone_id,
  commanderId: row.commander_id,
  name: row.name,
  type: row.type,
  operationArea: row.operation_area,
  status: row.status,
  startedAt: row.started_at,
  endedAt: row.ended_at,
});

export class MySqlMissionRepository implements MissionRepository {
  constructor(private readonly pool: Pool) {}
  async list() {
    const [rows] = await this.pool.query<MissionRow[]>(
      "SELECT id,drone_id,commander_id,name,type,operation_area,status,started_at,ended_at FROM missions ORDER BY created_at DESC",
    );
    return rows.map(mapMission);
  }
  async get(id: string) {
    const [rows] = await this.pool.execute<MissionRow[]>(
      "SELECT id,drone_id,commander_id,name,type,operation_area,status,started_at,ended_at FROM missions WHERE id=? LIMIT 1",
      [id],
    );
    return rows[0] ? mapMission(rows[0]) : null;
  }
  async appendEvent(missionId: string, eventType: string, payload: unknown, actorId?: string) {
    await this.pool.execute(
      "INSERT INTO mission_events (mission_id,actor_id,event_type,payload) VALUES (?,?,?,?)",
      [missionId, actorId ?? null, eventType, JSON.stringify(payload)],
    );
  }
  async listEvents(missionId: string) {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      "SELECT id,event_type AS type,payload,actor_id AS actorId,occurred_at AS occurredAt FROM mission_events WHERE mission_id=? ORDER BY occurred_at DESC",
      [missionId],
    );
    return rows;
  }
  async analytics(missionId: string) {
    const [[events], [detections], [alerts]] = await Promise.all([
      this.pool.execute<RowDataPacket[]>(
        "SELECT COUNT(*) AS count FROM mission_events WHERE mission_id=?",
        [missionId],
      ),
      this.pool.execute<RowDataPacket[]>(
        "SELECT COUNT(*) AS count FROM detections WHERE mission_id=?",
        [missionId],
      ),
      this.pool.execute<RowDataPacket[]>(
        "SELECT COUNT(*) AS count FROM alerts WHERE mission_id=?",
        [missionId],
      ),
    ]);
    return {
      missionId,
      eventCount: Number(events[0]?.count ?? 0),
      detectionCount: Number(detections[0]?.count ?? 0),
      alertCount: Number(alerts[0]?.count ?? 0),
    };
  }
  async userCanAccess(missionId: string, userId: string, role: string) {
    if (role === "admin") return true;
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      "SELECT 1 FROM mission_members WHERE mission_id=? AND user_id=? LIMIT 1",
      [missionId, userId],
    );
    return rows.length === 1;
  }
  async addMember(missionId: string, userId: string) {
    await this.pool.execute(
      "INSERT IGNORE INTO mission_members (mission_id,user_id) VALUES (?,?)",
      [missionId, userId],
    );
  }
  async listAccessible(userId: string, role: string) {
    if (role === "admin") return this.list();
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT m.id,m.name,m.type,m.status,m.progress,m.operation_area AS operationArea,
              m.commander_id AS commanderId,m.drone_id AS droneId,m.started_at AS startedAt
       FROM missions m INNER JOIN mission_members mm ON mm.mission_id=m.id
       WHERE mm.user_id=? ORDER BY m.started_at DESC`,
      [userId],
    );
    return rows;
  }
  async listDrones() {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      "SELECT id,name,model,firmware,status FROM drones ORDER BY id",
    );
    return rows;
  }
  async listWaypoints(missionId: string) {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT id,mission_id AS missionId,sequence_no AS sequence,name,kind,
              latitude AS lat,longitude AS lng,altitude_m AS altitude,status
       FROM waypoints WHERE mission_id=? ORDER BY sequence_no`,
      [missionId],
    );
    return rows;
  }
}
