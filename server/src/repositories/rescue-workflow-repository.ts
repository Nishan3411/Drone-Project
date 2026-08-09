import { randomUUID } from "node:crypto";
import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";
import {
  assertAuthorizationValid,
  assertTransition,
  type SupplyMissionState,
} from "../services/supply-workflow";

interface RescueTargetRow extends RowDataPacket {
  detectionId: string;
  trackId: string;
  confidence: number;
  activity: string;
  lat: number;
  lng: number;
  accuracyMeters: number | null;
  locationTimestamp: string;
  locationSource: "device_gps" | "operator_selected" | "simulated";
  operatorConfirmed: boolean;
  simulatedLocation: boolean;
  supplyMissionId: string | null;
  payloadId: string | null;
  payloadKind: "food" | "medicine" | "rescue_kit" | null;
  supplyStatus: SupplyMissionState | null;
  commandId: string | null;
  payloadName: string | null;
  quantity: number | null;
  unitWeightKg: number | null;
  totalWeightKg: number | null;
  capacityKg: number | null;
  authorizedAt: string | null;
  authorizationExpiresAt: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
}

interface SupplyMissionRow extends RowDataPacket {
  id: string;
  missionId: string;
  detectionId: string;
  targetId: string;
  payloadId: string;
  payloadKind: "food" | "medicine" | "rescue_kit";
  payloadName: string;
  quantity: number;
  unitWeightKg: number;
  totalWeightKg: number;
  capacityKg: number;
  status: SupplyMissionState;
  createdBy: string;
  createdAt: string;
  authorizedBy: string | null;
  authorizedAt: string | null;
  authorizationExpiresAt: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  commandId: string | null;
  failureReason: string | null;
}

function mysqlDate(value: unknown) {
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new Error("INVALID_TIMESTAMP");
  return date;
}

export class MySqlRescueWorkflowRepository {
  constructor(private readonly pool: Pool) {}

  async saveDetection(record: Record<string, unknown>) {
    await this.pool.execute(
      `INSERT INTO detections
       (id,mission_id,class,status,priority,confidence,latitude,longitude,first_seen_at,last_seen_at,bbox,model_version,track_id,activity,source,simulated_location,location_source,accuracy_m,location_captured_at,location_operator_confirmed,model_class_id,model_class_name,needs_review)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE confidence=VALUES(confidence),last_seen_at=VALUES(last_seen_at),bbox=VALUES(bbox),activity=VALUES(activity),latitude=VALUES(latitude),longitude=VALUES(longitude),simulated_location=VALUES(simulated_location),location_source=VALUES(location_source),accuracy_m=VALUES(accuracy_m),location_captured_at=VALUES(location_captured_at),location_operator_confirmed=VALUES(location_operator_confirmed),model_class_id=VALUES(model_class_id),model_class_name=VALUES(model_class_name),needs_review=VALUES(needs_review),status=IF(status='awaiting_verification',VALUES(status),status)`,
      [
        String(record.id),
        String(record.missionId),
        String(record.class),
        String(record.status),
        record.class === "person" ? "HIGH" : "MEDIUM",
        Number(record.confidence) * 100,
        Number(record.lat),
        Number(record.lng),
        mysqlDate(record.timestamp),
        mysqlDate(record.timestamp),
        JSON.stringify(record.bbox),
        "yolov10n",
        String(record.trackId),
        String(record.activity),
        String(record.source),
        Boolean(record.simulatedLocation),
        String(record.locationSource),
        record.accuracyMeters === null ? null : Number(record.accuracyMeters),
        mysqlDate(record.locationTimestamp),
        Boolean(record.operatorConfirmed),
        Number(record.classId),
        String(record.className),
        Boolean(record.needsReview),
      ],
    );
  }

  async saveDecision(detectionId: string, decision: string, actorId: string, decidedAt: string) {
    await this.pool.execute(
      "UPDATE detections SET status=?,operator_decision=?,decided_by=?,decided_at=? WHERE id=?",
      [decision, decision, actorId, mysqlDate(decidedAt), detectionId],
    );
  }

  async getDetection(id: string) {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT id,mission_id AS missionId,class,model_class_id AS classId,model_class_name AS className,
              confidence/100 AS confidence,needs_review AS needsReview,activity,source,bbox,status,
              simulated_location AS simulatedLocation,location_source AS locationSource,
              accuracy_m AS accuracyMeters,location_captured_at AS locationTimestamp,
              location_operator_confirmed AS operatorConfirmed,latitude AS lat,longitude AS lng,
              last_seen_at AS timestamp,track_id AS trackId
       FROM detections WHERE id=? LIMIT 1`,
      [id],
    );
    return rows[0] ?? null;
  }

  async listDetections(missionId: string) {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      "SELECT id,mission_id AS missionId,class,status,confidence,latitude AS lat,longitude AS lng,track_id AS trackId,activity,source,last_seen_at AS timestamp FROM detections WHERE mission_id=? ORDER BY last_seen_at DESC",
      [missionId],
    );
    return rows;
  }

  async listAlerts(missionId: string) {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      "SELECT id,mission_id AS missionId,severity,category,title,message,latitude,longitude,status,created_at AS createdAt,location_source AS locationSource,accuracy_m AS accuracyMeters,location_operator_confirmed AS operatorConfirmed FROM alerts WHERE mission_id=? ORDER BY created_at DESC",
      [missionId],
    );
    return rows;
  }

  async saveAlert(alert: Record<string, unknown>) {
    await this.pool.execute(
      `INSERT INTO alerts
       (id,mission_id,severity,category,title,message,latitude,longitude,status,created_at,location_source,accuracy_m,location_captured_at,location_operator_confirmed)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        String(alert.id),
        String(alert.missionId),
        String(alert.severity),
        String(alert.category),
        String(alert.title),
        String(alert.message),
        Number(alert.latitude),
        Number(alert.longitude),
        String(alert.status),
        mysqlDate(alert.createdAt),
        String(alert.locationSource),
        alert.accuracyMeters === null ? null : Number(alert.accuracyMeters),
        mysqlDate(alert.locationTimestamp),
        Boolean(alert.operatorConfirmed),
      ],
    );
  }

  private async event(
    connection: PoolConnection,
    missionId: string,
    actorId: string,
    type: string,
    payload: unknown,
  ) {
    await connection.execute(
      "INSERT INTO mission_events (mission_id,actor_id,event_type,payload) VALUES (?,?,?,?)",
      [missionId, actorId, type, JSON.stringify(payload)],
    );
  }

  async createSupplyMission(record: Record<string, unknown>) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [targets] = await connection.execute<RowDataPacket[]>(
        "SELECT id,status,latitude,longitude,location_source,accuracy_m,location_operator_confirmed FROM detections WHERE id=? AND mission_id=? FOR UPDATE",
        [String(record.detectionId), String(record.missionId)],
      );
      const target = targets[0];
      if (!target || target.status !== "confirmed_person")
        throw new Error("VERIFIED_PERSON_REQUIRED");
      if (target.latitude == null || target.longitude == null) throw new Error("LOCATION_REQUIRED");
      if (target.location_source === "simulated") throw new Error("LIVE_LOCATION_REQUIRED");
      if (target.location_source !== "simulated" && !target.location_operator_confirmed)
        throw new Error("LOCATION_VERIFICATION_REQUIRED");
      const [duplicates] = await connection.execute<RowDataPacket[]>(
        "SELECT id FROM rescue_supply_missions WHERE detection_id=? AND status IN ('PENDING','AUTHORIZED','DISPATCHED') LIMIT 1",
        [String(record.detectionId)],
      );
      if (duplicates.length) throw new Error("DUPLICATE_ACTIVE_SUPPLY_MISSION");
      await connection.execute(
        `INSERT INTO rescue_supply_missions
       (id,mission_id,detection_id,target_id,payload_id,payload_kind,payload_name,quantity,unit_weight_kg,total_weight_kg,capacity_kg,status,latitude,longitude,simulated_location,location_source,accuracy_m,location_captured_at,location_operator_confirmed,created_by,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          String(record.id),
          String(record.missionId),
          String(record.detectionId),
          String(record.targetId),
          String(record.payloadId),
          String(record.payloadKind),
          String(record.payloadName),
          Number(record.quantity),
          Number(record.unitWeightKg),
          Number(record.totalWeightKg),
          Number(record.capacityKg),
          String(record.status),
          Number(record.lat),
          Number(record.lng),
          Boolean(record.simulatedLocation),
          String(record.locationSource),
          record.accuracyMeters === null ? null : Number(record.accuracyMeters),
          mysqlDate(record.locationTimestamp),
          Boolean(record.operatorConfirmed),
          String(record.createdBy),
          mysqlDate(record.createdAt),
        ],
      );
      await this.event(
        connection,
        String(record.missionId),
        String(record.createdBy),
        "SUPPLY_MISSION_CREATED",
        record,
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async transitionSupplyMission(
    id: string,
    to: SupplyMissionState,
    actorId: string,
    options: { commandId?: string; failureReason?: string; authorizationTtlSeconds?: number } = {},
  ) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute<SupplyMissionRow[]>(
        `SELECT id,mission_id AS missionId,detection_id AS detectionId,target_id AS targetId,payload_id AS payloadId,
                payload_kind AS payloadKind,payload_name AS payloadName,quantity,unit_weight_kg AS unitWeightKg,
                total_weight_kg AS totalWeightKg,capacity_kg AS capacityKg,status,created_by AS createdBy,
                created_at AS createdAt,authorized_by AS authorizedBy,authorized_at AS authorizedAt,
                authorization_expires_at AS authorizationExpiresAt,dispatched_at AS dispatchedAt,
                delivered_at AS deliveredAt,command_id AS commandId,failure_reason AS failureReason
         FROM rescue_supply_missions WHERE id=? FOR UPDATE`,
        [id],
      );
      const mission = rows[0];
      if (!mission) throw new Error("SUPPLY_MISSION_NOT_FOUND");
      assertTransition(mission.status, to);
      const now = new Date();
      if ((to === "DISPATCHED" || to === "DELIVERED") && mission.authorizationExpiresAt)
        assertAuthorizationValid(mission.authorizationExpiresAt, now);
      const fields: string[] = ["status=?"];
      const values: Array<string | number | Date | null> = [to];
      if (to === "AUTHORIZED") {
        fields.push("authorized_by=?", "authorized_at=?", "authorization_expires_at=?");
        values.push(
          actorId,
          now,
          new Date(now.getTime() + (options.authorizationTtlSeconds ?? 300) * 1000),
        );
      }
      if (to === "DISPATCHED") {
        fields.push("dispatched_at=?");
        values.push(now);
      }
      if (to === "DELIVERED") {
        fields.push("delivered_at=?", "command_id=?");
        values.push(now, options.commandId ?? null);
      }
      if (to === "FAILED") {
        fields.push("failure_reason=?");
        values.push(options.failureReason ?? "Simulated delivery failed");
      }
      values.push(id);
      await connection.execute(
        `UPDATE rescue_supply_missions SET ${fields.join(",")} WHERE id=?`,
        values,
      );
      const eventType = `SUPPLY_MISSION_${to}`;
      await this.event(connection, mission.missionId, actorId, eventType, {
        id,
        status: to,
        ...options,
      });
      if (to === "DELIVERED") {
        await connection.execute(
          `INSERT INTO supply_delivery_evidence
           (id,supply_mission_id,mission_id,target_id,payload_kind,payload_name,quantity,total_weight_kg,operator_id,authorizer_id,created_at,authorized_at,dispatched_at,delivered_at,final_status,failure_reason,evidence)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [
            randomUUID(),
            id,
            mission.missionId,
            mission.targetId,
            mission.payloadKind,
            mission.payloadName,
            mission.quantity,
            mission.totalWeightKg,
            mission.createdBy,
            mission.authorizedBy,
            mission.createdAt,
            mission.authorizedAt,
            mission.dispatchedAt,
            now,
            "DELIVERED",
            null,
            JSON.stringify({ simulation: true, commandId: options.commandId ?? null }),
          ],
        );
      }
      await connection.commit();
      return { ...mission, status: to, commandId: options.commandId ?? mission.commandId };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async listTargets(missionId: string) {
    const [rows] = await this.pool.execute<RescueTargetRow[]>(
      `SELECT d.id AS detectionId,d.track_id AS trackId,d.confidence,d.activity,
              d.latitude AS lat,d.longitude AS lng,d.accuracy_m AS accuracyMeters,
              d.location_captured_at AS locationTimestamp,d.location_source AS locationSource,
              d.location_operator_confirmed AS operatorConfirmed,d.simulated_location AS simulatedLocation,
              r.id AS supplyMissionId,r.payload_id AS payloadId,
              r.payload_kind AS payloadKind,r.status AS supplyStatus,r.command_id AS commandId,
              r.payload_name AS payloadName,r.quantity,r.unit_weight_kg AS unitWeightKg,
              r.total_weight_kg AS totalWeightKg,r.capacity_kg AS capacityKg,
              r.authorized_at AS authorizedAt,r.authorization_expires_at AS authorizationExpiresAt,
              r.dispatched_at AS dispatchedAt,r.delivered_at AS deliveredAt
       FROM detections d
       LEFT JOIN rescue_supply_missions r ON r.id=(
         SELECT latest.id FROM rescue_supply_missions latest
         WHERE latest.detection_id=d.id ORDER BY latest.created_at DESC LIMIT 1
       )
       WHERE d.mission_id=? AND d.status='confirmed_person'
       ORDER BY d.last_seen_at DESC,r.created_at DESC`,
      [missionId],
    );
    return rows;
  }
}
