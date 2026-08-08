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
}
