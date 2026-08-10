import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";
import { randomUUID } from "node:crypto";
import {
  assertMissionTransition,
  missionIsEditable,
  type MissionWorkflowStatus,
} from "../services/mission-workflow";
import { validateMissionRoute } from "../services/mission-route";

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
      "SELECT id,alert_id AS alertId,detection_id AS detectionId,target_id AS targetId,drone_id AS droneId,commander_id AS commanderId,name,type,operation_area AS operationArea,status,priority,assigned_to AS assignedTo,authorized_by AS authorizedBy,created_at AS createdAt,updated_at AS updatedAt,authorized_at AS authorizedAt,dispatched_at AS dispatchedAt,started_at AS startedAt,completed_at AS completedAt,failed_at AS failedAt,cancelled_at AS cancelledAt FROM missions ORDER BY created_at DESC",
    );
    return rows as unknown as MissionSummary[];
  }
  async get(id: string) {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      "SELECT *,alert_id AS alertId,detection_id AS detectionId,target_id AS targetId,drone_id AS droneId,commander_id AS commanderId,operation_area AS operationArea,created_by AS createdBy,assigned_to AS assignedTo,authorized_by AS authorizedBy,created_at AS createdAt,updated_at AS updatedAt,authorized_at AS authorizedAt,dispatched_at AS dispatchedAt,started_at AS startedAt,completed_at AS completedAt,failed_at AS failedAt,cancelled_at AS cancelledAt,failure_reason AS failureReason,cancellation_reason AS cancellationReason,route_validation_status AS routeValidationStatus,route_validation_detail AS routeValidationDetail,route_validated_at AS routeValidatedAt FROM missions WHERE id=? LIMIT 1",
      [id],
    );
    return rows[0] ? (rows[0] as unknown as MissionSummary) : null;
  }
  async createFromAlert(input: {
    alertId: string;
    name: string;
    type: string;
    operationArea: string;
    priority: string;
    actorId: string;
    actorRole: string;
  }) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [alerts] = await connection.execute<RowDataPacket[]>(
        `SELECT a.id,a.status,a.detection_id AS detectionId,a.target_id AS targetId,d.mission_id AS sourceMissionId,d.status AS detectionStatus,d.latitude,d.longitude,d.location_source AS locationSource FROM alerts a INNER JOIN detections d ON d.id=a.detection_id WHERE a.id=? FOR UPDATE`,
        [input.alertId],
      );
      const alert = alerts[0];
      if (!alert)
        throw Object.assign(new Error("Alert or detection not found"), {
          status: 404,
          code: "ALERT_NOT_FOUND",
        });
      if (alert.status !== "IN_PROGRESS")
        throw Object.assign(new Error("Alert must be in progress before mission creation."), {
          status: 409,
          code: "ALERT_NOT_READY",
        });
      if (
        alert.detectionStatus !== "confirmed_person" ||
        alert.latitude == null ||
        alert.longitude == null
      )
        throw Object.assign(new Error("A verified target with a location is required."), {
          status: 409,
          code: "VERIFIED_TARGET_REQUIRED",
        });
      const [duplicates] = await connection.execute<RowDataPacket[]>(
        "SELECT id FROM missions WHERE alert_id=? AND status NOT IN ('COMPLETED','FAILED','CANCELLED') LIMIT 1 FOR UPDATE",
        [input.alertId],
      );
      if (duplicates.length)
        throw Object.assign(new Error("An active mission already exists for this alert."), {
          status: 409,
          code: "DUPLICATE_ACTIVE_MISSION",
        });
      const id = `MSN-${new Date().getUTCFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;
      await connection.execute(
        `INSERT INTO missions (id,alert_id,detection_id,target_id,commander_id,name,type,operation_area,status,priority,created_by) VALUES (?,?,?,?,?,?,?,?, 'DRAFT',?,?)`,
        [
          id,
          input.alertId,
          alert.detectionId,
          alert.targetId,
          input.actorRole === "commander" ? input.actorId : null,
          input.name,
          input.type,
          input.operationArea,
          input.priority,
          input.actorId,
        ],
      );
      await connection.execute("INSERT INTO mission_members (mission_id,user_id) VALUES (?,?)", [
        id,
        input.actorId,
      ]);
      await connection.execute(
        "INSERT IGNORE INTO mission_members (mission_id,user_id) SELECT ?,user_id FROM mission_members WHERE mission_id=?",
        [id, String(alert.sourceMissionId)],
      );
      await this.record(
        connection,
        id,
        input.actorId,
        input.actorRole,
        "MISSION_CREATED",
        null,
        "DRAFT",
        { alertId: input.alertId },
      );
      await connection.commit();
      return (await this.get(id))!;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
  async assign(id: string, assignedTo: string, actorId: string, actorRole: string) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [missions] = await connection.execute<RowDataPacket[]>(
        "SELECT status FROM missions WHERE id=? FOR UPDATE",
        [id],
      );
      if (!missions[0])
        throw Object.assign(new Error("Mission not found"), {
          status: 404,
          code: "MISSION_NOT_FOUND",
        });
      if (!missionIsEditable(String(missions[0].status)))
        throw Object.assign(new Error("Mission is route-locked."), {
          status: 409,
          code: "MISSION_LOCKED",
        });
      const [users] = await connection.execute<RowDataPacket[]>(
        "SELECT u.id FROM users u WHERE u.id=? AND u.status='ACTIVE' AND u.email_verified_at IS NOT NULL AND u.role IN ('operator','commander') FOR UPDATE",
        [assignedTo],
      );
      if (!users[0])
        throw Object.assign(new Error("Invalid mission assignee"), {
          status: 409,
          code: "INVALID_MISSION_ASSIGNEE",
        });
      await connection.execute("UPDATE missions SET assigned_to=?,version=version+1 WHERE id=?", [
        assignedTo,
        id,
      ]);
      await connection.execute(
        "INSERT IGNORE INTO mission_members (mission_id,user_id) VALUES (?,?)",
        [id, assignedTo],
      );
      await this.record(
        connection,
        id,
        actorId,
        actorRole,
        "MISSION_ASSIGNED",
        String(missions[0].status),
        String(missions[0].status),
        { assignedTo },
      );
      await connection.commit();
      return (await this.get(id))!;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
  async addWaypoint(
    missionId: string,
    point: Record<string, unknown>,
    actorId: string,
    actorRole: string,
  ) {
    return this.mutateWaypoint(missionId, actorId, actorRole, async (connection) => {
      const id = randomUUID();
      const [[count]] = await connection.query<RowDataPacket[]>(
        "SELECT COUNT(*) count FROM waypoints WHERE mission_id=?",
        [missionId],
      );
      await connection.execute(
        "INSERT INTO waypoints (id,mission_id,sequence_no,name,kind,latitude,longitude,altitude_m,status) VALUES (?,?,?,?,?,?,?,?, 'PENDING')",
        [
          id,
          missionId,
          Number(count.count) + 1,
          String(point.name),
          String(point.action),
          Number(point.lat),
          Number(point.lng),
          Number(point.altitude),
        ],
      );
      return "WAYPOINT_ADDED";
    });
  }
  async updateWaypoint(
    missionId: string,
    waypointId: string,
    point: Record<string, unknown>,
    actorId: string,
    actorRole: string,
  ) {
    return this.mutateWaypoint(missionId, actorId, actorRole, async (connection) => {
      const [result] = await connection.execute(
        "UPDATE waypoints SET name=?,kind=?,latitude=?,longitude=?,altitude_m=? WHERE id=? AND mission_id=?",
        [
          String(point.name),
          String(point.action),
          Number(point.lat),
          Number(point.lng),
          Number(point.altitude),
          waypointId,
          missionId,
        ],
      );
      if ((result as { affectedRows: number }).affectedRows !== 1)
        throw Object.assign(new Error("Waypoint not found"), {
          status: 404,
          code: "WAYPOINT_NOT_FOUND",
        });
      return "WAYPOINT_UPDATED";
    });
  }
  async deleteWaypoint(missionId: string, waypointId: string, actorId: string, actorRole: string) {
    return this.mutateWaypoint(missionId, actorId, actorRole, async (connection) => {
      const [result] = await connection.execute(
        "DELETE FROM waypoints WHERE id=? AND mission_id=?",
        [waypointId, missionId],
      );
      if ((result as { affectedRows: number }).affectedRows !== 1)
        throw Object.assign(new Error("Waypoint not found"), {
          status: 404,
          code: "WAYPOINT_NOT_FOUND",
        });
      return "WAYPOINT_DELETED";
    });
  }
  private async mutateWaypoint(
    missionId: string,
    actorId: string,
    actorRole: string,
    mutation: (connection: PoolConnection) => Promise<string>,
  ) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [missions] = await connection.execute<RowDataPacket[]>(
        "SELECT status FROM missions WHERE id=? FOR UPDATE",
        [missionId],
      );
      if (!missions[0])
        throw Object.assign(new Error("Mission not found"), {
          status: 404,
          code: "MISSION_NOT_FOUND",
        });
      if (!missionIsEditable(String(missions[0].status)))
        throw Object.assign(new Error("Authorized mission routes are locked."), {
          status: 409,
          code: "MISSION_LOCKED",
        });
      const action = await mutation(connection);
      const [points] = await connection.execute<RowDataPacket[]>(
        "SELECT id FROM waypoints WHERE mission_id=? ORDER BY sequence_no,created_at,id FOR UPDATE",
        [missionId],
      );
      for (let i = 0; i < points.length; i++)
        await connection.execute("UPDATE waypoints SET sequence_no=? WHERE id=?", [
          i + 1,
          points[i]!.id,
        ]);
      await connection.execute(
        "UPDATE missions SET route_validation_status=NULL,route_validation_detail=NULL,route_validated_at=NULL,version=version+1 WHERE id=?",
        [missionId],
      );
      await this.record(
        connection,
        missionId,
        actorId,
        actorRole,
        action,
        String(missions[0].status),
        String(missions[0].status),
        {},
      );
      await connection.commit();
      return this.listWaypoints(missionId);
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
  async validateRoute(id: string, actorId: string, actorRole: string) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [missions] = await connection.execute<RowDataPacket[]>(
        "SELECT status FROM missions WHERE id=? FOR UPDATE",
        [id],
      );
      if (!missions[0])
        throw Object.assign(new Error("Mission not found"), {
          status: 404,
          code: "MISSION_NOT_FOUND",
        });
      const [points] = await connection.execute<RowDataPacket[]>(
        "SELECT latitude AS lat,longitude AS lng,altitude_m AS altitude FROM waypoints WHERE mission_id=? ORDER BY sequence_no",
        [id],
      );
      const result = validateMissionRoute(
        points.map((p) => ({
          lat: Number(p.lat),
          lng: Number(p.lng),
          altitude: Number(p.altitude),
        })),
      );
      await connection.execute(
        "UPDATE missions SET route_validation_status=?,route_validation_detail=?,route_validated_at=NOW(3),version=version+1 WHERE id=?",
        [result.valid ? "VALID" : "REJECTED", JSON.stringify(result), id],
      );
      await this.record(
        connection,
        id,
        actorId,
        actorRole,
        "ROUTE_UPDATED",
        String(missions[0].status),
        String(missions[0].status),
        result,
      );
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
  async transition(
    id: string,
    to: MissionWorkflowStatus,
    actorId: string,
    actorRole: string,
    note?: string,
  ) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute<RowDataPacket[]>(
        "SELECT status,assigned_to AS assignedTo,route_validation_status AS routeStatus FROM missions WHERE id=? FOR UPDATE",
        [id],
      );
      const mission = rows[0];
      if (!mission)
        throw Object.assign(new Error("Mission not found"), {
          status: 404,
          code: "MISSION_NOT_FOUND",
        });
      const from = String(mission.status) as MissionWorkflowStatus;
      assertMissionTransition(from, to);
      if (to === "PENDING" && mission.routeStatus !== "VALID")
        throw Object.assign(new Error("Route must pass server validation."), {
          status: 409,
          code: "ROUTE_NOT_VALIDATED",
        });
      if (to === "AUTHORIZED" && (!mission.assignedTo || mission.routeStatus !== "VALID"))
        throw Object.assign(new Error("Assignment and a valid route are required."), {
          status: 409,
          code: "MISSION_NOT_READY",
        });
      if (to === "DISPATCHED")
        throw Object.assign(new Error("No live drone provider is connected."), {
          status: 503,
          code: "DRONE_NOT_CONNECTED",
        });
      const fields: Record<string, unknown> = { status: to };
      if (to === "AUTHORIZED")
        Object.assign(fields, { authorized_by: actorId, authorized_at: new Date() });
      if (to === "IN_PROGRESS") Object.assign(fields, { started_at: new Date() });
      if (to === "COMPLETED")
        Object.assign(fields, { completed_at: new Date(), ended_at: new Date() });
      if (to === "FAILED") Object.assign(fields, { failed_at: new Date(), failure_reason: note });
      if (to === "CANCELLED")
        Object.assign(fields, { cancelled_at: new Date(), cancellation_reason: note });
      const entries = Object.entries(fields);
      await connection.execute({
        sql: `UPDATE missions SET ${entries.map(([key]) => `\`${key}\`=?`).join(",")},version=version+1 WHERE id=?`,
        values: [...entries.map(([, value]) => value), id],
      });
      const action = `MISSION_${to}`;
      await this.record(connection, id, actorId, actorRole, action, from, to, { note });
      await connection.commit();
      return (await this.get(id))!;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
  private async record(
    connection: PoolConnection,
    missionId: string,
    actorId: string,
    role: string,
    action: string,
    previousState: string | null,
    newState: string,
    metadata: unknown,
  ) {
    await connection.execute(
      "INSERT INTO mission_events (mission_id,actor_id,event_type,payload) VALUES (?,?,?,?)",
      [missionId, actorId, action, JSON.stringify({ previousState, newState, metadata })],
    );
    await connection.execute(
      "INSERT INTO audit_events (user_id,role,action,mission_id,result,metadata) VALUES (?,?,?,?, 'SUCCESS',?)",
      [actorId, role, action, missionId, JSON.stringify({ previousState, newState, metadata })],
    );
  }
  async appendEvent(missionId: string, eventType: string, payload: unknown, actorId?: string) {
    await this.pool.execute(
      "INSERT INTO mission_events (mission_id,actor_id,event_type,payload) VALUES (?,?,?,?)",
      [missionId, actorId ?? null, eventType, JSON.stringify(payload)],
    );
  }
  async providerTransition(
    id: string,
    to: MissionWorkflowStatus,
    eventType: string,
    payload: unknown,
  ) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute<RowDataPacket[]>(
        "SELECT status FROM missions WHERE id=? FOR UPDATE",
        [id],
      );
      if (!rows[0])
        throw Object.assign(new Error("Mission not found"), {
          status: 404,
          code: "MISSION_NOT_FOUND",
        });
      const from = String(rows[0].status) as MissionWorkflowStatus;
      assertMissionTransition(from, to);
      const timestamp =
        to === "DISPATCHED"
          ? "dispatched_at"
          : to === "IN_PROGRESS"
            ? "started_at"
            : to === "COMPLETED"
              ? "completed_at"
              : to === "FAILED"
                ? "failed_at"
                : null;
      await connection.execute(
        `UPDATE missions SET status=?${timestamp ? `,${timestamp}=NOW(3)` : ""},version=version+1 WHERE id=?`,
        [to, id],
      );
      await connection.execute(
        "INSERT INTO mission_events (mission_id,event_type,payload) VALUES (?,?,?)",
        [
          id,
          eventType,
          JSON.stringify({ previousState: from, newState: to, ...(payload as object) }),
        ],
      );
      await connection.commit();
      return (await this.get(id))!;
    } catch (e) {
      await connection.rollback();
      throw e;
    } finally {
      connection.release();
    }
  }
  async assignDrone(id: string, droneId: string) {
    await this.pool.execute("UPDATE missions SET drone_id=?,version=version+1 WHERE id=?", [
      droneId,
      id,
    ]);
  }
  async activeForDrone(droneId: string) {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      "SELECT id,status FROM missions WHERE drone_id=? AND status IN ('DISPATCHED','IN_PROGRESS')",
      [droneId],
    );
    return rows;
  }
  async markWaypointReached(missionId: string, waypointId: string) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute<RowDataPacket[]>(
        "SELECT sequence_no AS sequence FROM waypoints WHERE id=? AND mission_id=? FOR UPDATE",
        [waypointId, missionId],
      );
      if (!rows[0])
        throw Object.assign(new Error("Waypoint not found"), {
          status: 404,
          code: "WAYPOINT_NOT_FOUND",
        });
      await connection.execute("UPDATE waypoints SET status='COMPLETE' WHERE id=?", [waypointId]);
      await connection.execute(
        "UPDATE waypoints SET status='CURRENT' WHERE mission_id=? AND sequence_no=(SELECT next_sequence FROM (SELECT MIN(sequence_no) next_sequence FROM waypoints WHERE mission_id=? AND sequence_no>?) candidate)",
        [missionId, missionId, rows[0].sequence],
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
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
      `SELECT m.id,m.name,m.type,m.status,
              CASE m.status WHEN 'DRAFT' THEN 10 WHEN 'PENDING' THEN 25 WHEN 'AUTHORIZED' THEN 40
                WHEN 'DISPATCHED' THEN 55 WHEN 'IN_PROGRESS' THEN 75 WHEN 'COMPLETED' THEN 100
                WHEN 'FAILED' THEN 100 WHEN 'CANCELLED' THEN 100 ELSE 0 END AS progress,
              m.operation_area AS operationArea,
              m.alert_id AS alertId,m.detection_id AS detectionId,m.target_id AS targetId,m.priority,
              m.commander_id AS commanderId,m.assigned_to AS assignedTo,m.authorized_by AS authorizedBy,
              m.drone_id AS droneId,m.created_at AS createdAt,m.updated_at AS updatedAt,m.started_at AS startedAt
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
