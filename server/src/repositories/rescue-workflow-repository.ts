import { randomUUID } from "node:crypto";
import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";
import {
  assertAuthorizationJustified,
  assertAuthorizationValid,
  assertTransition,
  type SupplyMissionState,
} from "../services/supply-workflow";
import {
  assertAlertTransition,
  normalizeLegacyAlertStatus,
  type AlertStatus,
} from "../services/alert-workflow";

type OperationalRole = "operator" | "commander";

const sqlLimit = (value: number, fallback = 100) => {
  const normalized = Number.isFinite(value) ? Math.trunc(value) : fallback;
  return Math.min(Math.max(normalized, 1), 500);
};

interface AlertTransitionInput {
  alertId: string;
  requestedStatus: AlertStatus;
  actorId: string;
  actorRole: OperationalRole;
  assignedTo?: string;
  note?: string;
}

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
       (id,mission_id,class,status,priority,confidence,latitude,longitude,first_seen_at,last_seen_at,bbox,model_name,model_version,evidence_reference,frame_count,track_id,activity,source,simulated_location,location_source,accuracy_m,location_captured_at,location_operator_confirmed,model_class_id,model_class_name,needs_review)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE confidence=VALUES(confidence),last_seen_at=VALUES(last_seen_at),bbox=VALUES(bbox),activity=VALUES(activity),frame_count=VALUES(frame_count),evidence_reference=VALUES(evidence_reference),latitude=VALUES(latitude),longitude=VALUES(longitude),simulated_location=VALUES(simulated_location),location_source=VALUES(location_source),accuracy_m=VALUES(accuracy_m),location_captured_at=VALUES(location_captured_at),location_operator_confirmed=VALUES(location_operator_confirmed),model_class_id=VALUES(model_class_id),model_class_name=VALUES(model_class_name),needs_review=VALUES(needs_review),status=IF(status='awaiting_verification',VALUES(status),status)`,
      [
        String(record.id),
        String(record.missionId),
        String(record.class),
        String(record.status),
        record.class === "person" ? "HIGH" : "MEDIUM",
        Number(record.confidence) * 100,
        Number(record.lat),
        Number(record.lng),
        mysqlDate(record.firstSeen ?? record.timestamp),
        mysqlDate(record.lastSeen ?? record.timestamp),
        JSON.stringify(record.bbox),
        String(record.modelName ?? "YOLOv10n"),
        String(record.modelVersion ?? "unknown"),
        String(record.evidenceReference ?? ""),
        Number(record.frameCount ?? 1),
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

  async saveDecision(
    detectionId: string,
    decision: string,
    actorId: string,
    decidedAt: string,
    reason?: string,
  ) {
    await this.pool.execute(
      "UPDATE detections SET status=?,operator_decision=?,decided_by=?,decided_at=?,verification_reason=? WHERE id=?",
      [decision, decision, actorId, mysqlDate(decidedAt), reason ?? null, detectionId],
    );
  }

  async getDetection(id: string) {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT id,mission_id AS missionId,class,model_class_id AS classId,model_class_name AS className,
              confidence/100 AS confidence,needs_review AS needsReview,activity,source,bbox,status,
              simulated_location AS simulatedLocation,location_source AS locationSource,
              accuracy_m AS accuracyMeters,location_captured_at AS locationTimestamp,
              location_operator_confirmed AS operatorConfirmed,latitude AS lat,longitude AS lng,
              first_seen_at AS firstSeen,last_seen_at AS lastSeen,last_seen_at AS timestamp,track_id AS trackId,
              frame_count AS frameCount,model_name AS modelName,model_version AS modelVersion,evidence_reference AS evidenceReference,
              decided_by AS verifiedBy,decided_at AS verifiedAt,verification_reason AS verificationReason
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
  async listRecentDetections(limit = 100) {
    const safeLimit = sqlLimit(limit);
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT id,mission_id AS missionId,class,status,confidence/100 AS confidence,track_id AS trackId,activity,source,model_name AS modelName,model_version AS modelVersion,frame_count AS frameCount,first_seen_at AS firstSeen,last_seen_at AS lastSeen,decided_by AS verifiedBy,decided_at AS verifiedAt FROM detections ORDER BY last_seen_at DESC LIMIT ${safeLimit}`,
    );
    return rows;
  }

  async listAlerts(missionId: string) {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT a.id,a.mission_id AS missionId,a.detection_id AS detectionId,a.target_id AS targetId,
              a.severity,a.category,a.title,a.message,a.latitude,a.longitude,a.confidence,a.activity,a.status,
              a.created_at AS createdAt,a.updated_at AS updatedAt,a.location_source AS locationSource,
              a.accuracy_m AS accuracyMeters,a.location_captured_at AS locationTimestamp,
              a.location_operator_confirmed AS operatorConfirmed,a.acknowledged_by AS acknowledgedBy,
              a.acknowledged_at AS acknowledgedAt,a.assigned_to AS assignedTo,u.display_name AS assignedToName,
              a.assigned_at AS assignedAt,a.started_by AS startedBy,a.started_at AS startedAt,
              a.resolved_by AS resolvedBy,a.resolved_at AS resolvedAt,a.resolution_note AS resolutionNote,
              a.escalated_by AS escalatedBy,a.escalated_at AS escalatedAt,a.escalation_reason AS escalationReason,
              a.cancelled_by AS cancelledBy,a.cancelled_at AS cancelledAt,a.cancellation_reason AS cancellationReason
       FROM alerts a LEFT JOIN users u ON u.id=a.assigned_to
       WHERE a.mission_id=? ORDER BY a.created_at DESC`,
      [missionId],
    );
    return rows.map((row) => ({ ...row, status: normalizeLegacyAlertStatus(String(row.status)) }));
  }

  async listAllAlerts(limit = 100) {
    const safeLimit = sqlLimit(limit);
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT a.id,a.mission_id AS missionId,a.detection_id AS detectionId,a.target_id AS targetId,
              a.severity,a.category,a.title,a.message,a.latitude,a.longitude,a.confidence,a.activity,a.status,
              a.created_at AS createdAt,a.updated_at AS updatedAt,a.assigned_to AS assignedTo,
              u.display_name AS assignedToName,a.acknowledged_at AS acknowledgedAt,a.assigned_at AS assignedAt,
              a.started_at AS startedAt,a.resolved_at AS resolvedAt,a.resolution_note AS resolutionNote,
              a.escalated_at AS escalatedAt,a.cancelled_at AS cancelledAt
       FROM alerts a LEFT JOIN users u ON u.id=a.assigned_to
       ORDER BY a.updated_at DESC LIMIT ${safeLimit}`,
    );
    return rows.map((row) => ({ ...row, status: normalizeLegacyAlertStatus(String(row.status)) }));
  }

  async getAlert(id: string, connection: Pool | PoolConnection = this.pool) {
    const [rows] = await connection.execute<RowDataPacket[]>(
      `SELECT a.id,a.mission_id AS missionId,a.detection_id AS detectionId,a.target_id AS targetId,
              a.severity,a.category,a.title,a.message,a.latitude,a.longitude,a.confidence,a.activity,a.status,
              a.created_at AS createdAt,a.updated_at AS updatedAt,a.location_source AS locationSource,
              a.accuracy_m AS accuracyMeters,a.location_captured_at AS locationTimestamp,
              a.location_operator_confirmed AS operatorConfirmed,a.acknowledged_by AS acknowledgedBy,
              a.acknowledged_at AS acknowledgedAt,a.assigned_to AS assignedTo,u.display_name AS assignedToName,
              a.assigned_at AS assignedAt,a.started_by AS startedBy,a.started_at AS startedAt,
              a.resolved_by AS resolvedBy,a.resolved_at AS resolvedAt,a.resolution_note AS resolutionNote,
              a.escalated_by AS escalatedBy,a.escalated_at AS escalatedAt,a.escalation_reason AS escalationReason,
              a.cancelled_by AS cancelledBy,a.cancelled_at AS cancelledAt,a.cancellation_reason AS cancellationReason
       FROM alerts a LEFT JOIN users u ON u.id=a.assigned_to WHERE a.id=? LIMIT 1`,
      [id],
    );
    const row = rows[0];
    return row ? { ...row, status: normalizeLegacyAlertStatus(String(row.status)) } : null;
  }

  async saveAlert(alert: Record<string, unknown>) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute(
        `INSERT INTO alerts
       (id,mission_id,detection_id,target_id,severity,category,title,message,latitude,longitude,confidence,activity,status,created_by,created_at,location_source,accuracy_m,location_captured_at,location_operator_confirmed)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          String(alert.id),
          String(alert.missionId),
          alert.detectionId ? String(alert.detectionId) : null,
          alert.targetId ? String(alert.targetId) : null,
          String(alert.severity),
          String(alert.category),
          String(alert.title),
          String(alert.message),
          Number(alert.latitude),
          Number(alert.longitude),
          alert.confidence == null ? null : Number(alert.confidence),
          alert.activity ? String(alert.activity) : null,
          normalizeLegacyAlertStatus(String(alert.status)),
          alert.createdBy ? String(alert.createdBy) : null,
          mysqlDate(alert.createdAt),
          String(alert.locationSource),
          alert.accuracyMeters === null ? null : Number(alert.accuracyMeters),
          mysqlDate(alert.locationTimestamp),
          Boolean(alert.operatorConfirmed),
        ],
      );
      const actorId = String(alert.createdBy);
      const missionId = String(alert.missionId);
      const metadata = { alertId: alert.id, detectionId: alert.detectionId, status: "CREATED" };
      await connection.execute(
        "INSERT INTO audit_events (user_id,role,action,mission_id,target_id,result,metadata) VALUES (?,?,'ALERT_CREATED',?,?, 'SUCCESS',?)",
        [
          actorId,
          String(alert.createdByRole ?? "operator"),
          missionId,
          String(alert.targetId ?? alert.id),
          JSON.stringify(metadata),
        ],
      );
      await this.event(connection, missionId, actorId, "ALERT_CREATED", metadata);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async transitionAlert(input: AlertTransitionInput) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute<RowDataPacket[]>(
        "SELECT id,mission_id AS missionId,status,assigned_to AS assignedTo FROM alerts WHERE id=? FOR UPDATE",
        [input.alertId],
      );
      const alert = rows[0];
      if (!alert)
        throw Object.assign(new Error("Alert not found"), { status: 404, code: "ALERT_NOT_FOUND" });
      const previousStatus = normalizeLegacyAlertStatus(String(alert.status));
      assertAlertTransition(previousStatus, input.requestedStatus);

      if (input.requestedStatus === "ASSIGNED") {
        if (input.actorRole !== "commander")
          throw Object.assign(new Error("Only a commander may assign alerts."), {
            status: 403,
            code: "FORBIDDEN",
          });
        const [users] = await connection.execute<RowDataPacket[]>(
          `SELECT u.id,u.role,u.status,u.email_verified_at AS emailVerifiedAt
           FROM users u INNER JOIN mission_members mm ON mm.user_id=u.id AND mm.mission_id=?
           WHERE u.id=? LIMIT 1 FOR UPDATE`,
          [String(alert.missionId), input.assignedTo ?? ""],
        );
        const assignee = users[0];
        if (!assignee)
          throw Object.assign(
            new Error("Assigned operational user was not found in this mission."),
            { status: 409, code: "INVALID_ALERT_ASSIGNEE" },
          );
        if (
          !["operator", "commander"].includes(String(assignee.role)) ||
          assignee.status !== "ACTIVE" ||
          !assignee.emailVerifiedAt
        )
          throw Object.assign(
            new Error("Alert assignee must be an active, verified operator or commander."),
            { status: 409, code: "INVALID_ALERT_ASSIGNEE" },
          );
      }
      if (
        ["IN_PROGRESS", "RESOLVED"].includes(input.requestedStatus) &&
        input.actorRole === "operator" &&
        String(alert.assignedTo) !== input.actorId
      )
        throw Object.assign(new Error("Only the assigned operator may update this alert."), {
          status: 403,
          code: "ALERT_NOT_ASSIGNED_TO_ACTOR",
        });

      const now = new Date();
      const updates: Record<string, unknown> = { status: input.requestedStatus };
      if (input.requestedStatus === "ACKNOWLEDGED")
        Object.assign(updates, { acknowledged_by: input.actorId, acknowledged_at: now });
      if (input.requestedStatus === "ASSIGNED")
        Object.assign(updates, { assigned_to: input.assignedTo, assigned_at: now });
      if (input.requestedStatus === "IN_PROGRESS")
        Object.assign(updates, { started_by: input.actorId, started_at: now });
      if (input.requestedStatus === "RESOLVED")
        Object.assign(updates, {
          resolved_by: input.actorId,
          resolved_at: now,
          resolution_note: input.note,
        });
      if (input.requestedStatus === "ESCALATED")
        Object.assign(updates, {
          escalated_by: input.actorId,
          escalated_at: now,
          escalation_reason: input.note,
        });
      if (input.requestedStatus === "CANCELLED")
        Object.assign(updates, {
          cancelled_by: input.actorId,
          cancelled_at: now,
          cancellation_reason: input.note,
        });
      const entries = Object.entries(updates);
      const updateValues = [...entries.map(([, value]) => value ?? null), input.alertId] as Array<
        string | number | boolean | Date | null
      >;
      await connection.execute({
        sql: `UPDATE alerts SET ${entries.map(([key]) => `\`${key}\`=?`).join(",")} WHERE id=?`,
        values: updateValues,
      });
      const action =
        input.requestedStatus === "IN_PROGRESS"
          ? "ALERT_STARTED"
          : `ALERT_${input.requestedStatus}`;
      await connection.execute(
        "INSERT INTO audit_events (user_id,role,action,mission_id,target_id,result,metadata) VALUES (?,?,?,?,?,'SUCCESS',?)",
        [
          input.actorId,
          input.actorRole,
          action,
          String(alert.missionId),
          input.alertId,
          JSON.stringify({
            alertId: input.alertId,
            previousStatus,
            newStatus: input.requestedStatus,
            assignedTo: input.assignedTo ?? null,
            note: input.note ?? null,
          }),
        ],
      );
      await this.event(connection, String(alert.missionId), input.actorId, action, {
        alertId: input.alertId,
        previousStatus,
        newStatus: input.requestedStatus,
        assignedTo: input.assignedTo ?? null,
        note: input.note ?? null,
      });
      await connection.commit();
      return (await this.getAlert(input.alertId))!;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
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
        `SELECT d.id,d.status,d.latitude,d.longitude,d.location_source,d.accuracy_m,d.location_operator_confirmed
         FROM detections d INNER JOIN missions m ON m.detection_id=d.id
         WHERE d.id=? AND m.id=? FOR UPDATE`,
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
    options: {
      commandId?: string;
      failureReason?: string;
      authorizationTtlSeconds?: number;
      justification?: string;
    } = {},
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
      const now = new Date();
      assertTransition(mission.status, to, mission.authorizationExpiresAt, now);
      // Authorization gates launching the delivery; once dispatched, the flight may outlast it.
      if (to === "DISPATCHED" && mission.authorizationExpiresAt)
        assertAuthorizationValid(mission.authorizationExpiresAt, now);
      if (to === "AUTHORIZED") {
        const [detections] = await connection.execute<RowDataPacket[]>(
          "SELECT confidence FROM detections WHERE id=?",
          [mission.detectionId],
        );
        assertAuthorizationJustified(Number(detections[0]?.confidence ?? 0), options.justification);
      }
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
  async findDispatchableSupplyMission(missionId: string) {
    const [rows] = await this.pool.execute<SupplyMissionRow[]>(
      `SELECT id,mission_id AS missionId,detection_id AS detectionId,target_id AS targetId,payload_id AS payloadId,payload_kind AS payloadKind,payload_name AS payloadName,quantity,unit_weight_kg AS unitWeightKg,total_weight_kg AS totalWeightKg,capacity_kg AS capacityKg,status,created_by AS createdBy,created_at AS createdAt,authorized_by AS authorizedBy,authorized_at AS authorizedAt,authorization_expires_at AS authorizationExpiresAt,dispatched_at AS dispatchedAt,delivered_at AS deliveredAt,command_id AS commandId,failure_reason AS failureReason FROM rescue_supply_missions WHERE mission_id=? AND status='DISPATCHED' ORDER BY created_at DESC LIMIT 1`,
      [missionId],
    );
    return rows[0] ?? null;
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
       INNER JOIN missions m ON m.detection_id=d.id
       LEFT JOIN rescue_supply_missions r ON r.id=(
         SELECT latest.id FROM rescue_supply_missions latest
         WHERE latest.detection_id=d.id ORDER BY latest.created_at DESC LIMIT 1
       )
       WHERE m.id=? AND d.status='confirmed_person'
       ORDER BY d.last_seen_at DESC,r.created_at DESC`,
      [missionId],
    );
    return rows;
  }
  async listDeliveryEvidence(missionId: string) {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT id,supply_mission_id AS supplyMissionId,mission_id AS missionId,target_id AS targetId,
              payload_kind AS payloadKind,payload_name AS payloadName,quantity,
              total_weight_kg AS totalWeightKg,operator_id AS operatorId,authorizer_id AS authorizerId,
              created_at AS createdAt,authorized_at AS authorizedAt,dispatched_at AS dispatchedAt,
              delivered_at AS deliveredAt,final_status AS finalStatus,failure_reason AS failureReason,evidence
       FROM supply_delivery_evidence WHERE mission_id=? ORDER BY delivered_at`,
      [missionId],
    );
    return rows;
  }
}
