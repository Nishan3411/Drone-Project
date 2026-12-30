import { createHmac, randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import type { RowDataPacket } from "mysql2/promise";
import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { db } from "../src/db/mysql";
import { MySqlAuthRepository } from "../src/repositories/auth-repository";
import { MySqlRescueWorkflowRepository } from "../src/repositories/rescue-workflow-repository";
import { env } from "../src/config/env";
import { MySqlMissionRepository } from "../src/repositories/mission-repository";
import { testMailbox } from "../src/services/email";

describe("MySQL persistence integration", () => {
  const workflow = new MySqlRescueWorkflowRepository(db);
  const auth = new MySqlAuthRepository(db);
  const detectionId = `DET-INT-${randomUUID()}`;
  const alertId = `ALR-INT-${randomUUID()}`;
  const concurrentAlertId = `ALR-CONCURRENT-${randomUUID()}`;
  const missionAlertId = `ALR-MISSION-${randomUUID()}`;
  let createdMissionId = "";
  const userId = randomUUID();
  const deletedUserId = randomUUID();
  const concurrentDeletedUserId = randomUUID();
  let emailFlowUserId = "";
  const emailFlowAddress = `auth-flow-${randomUUID()}@example.com`;

  afterAll(async () => {
    if (createdMissionId) {
      await db.execute("DELETE FROM mission_events WHERE mission_id=?", [createdMissionId]);
      await db.execute("DELETE FROM audit_events WHERE mission_id=?", [createdMissionId]);
      await db.execute("DELETE FROM missions WHERE id=?", [createdMissionId]);
    }
    await db.execute("DELETE FROM alerts WHERE id=?", [missionAlertId]);
    await db.execute("DELETE FROM audit_events WHERE target_id IN (?,?)", [
      alertId,
      concurrentAlertId,
    ]);
    await db.execute("DELETE FROM alerts WHERE id IN (?,?)", [alertId, concurrentAlertId]);
    await db.execute("DELETE FROM detections WHERE id=?", [detectionId]);
    await db.execute("DELETE FROM users WHERE id=?", [userId]);
    await db.execute("DELETE FROM audit_events WHERE target_id IN (?,?)", [
      deletedUserId,
      concurrentDeletedUserId,
    ]);
    await db.execute("DELETE FROM users WHERE id IN (?,?)", [
      deletedUserId,
      concurrentDeletedUserId,
    ]);
    if (emailFlowUserId) {
      await db.execute("DELETE FROM auth_sessions WHERE user_id=?", [emailFlowUserId]);
      await db.execute("DELETE FROM auth_challenges WHERE user_id=?", [emailFlowUserId]);
      await db.execute("DELETE FROM users WHERE id=?", [emailFlowUserId]);
    }
    await db.end();
  });

  it("completes administrator-created email verification and role activation", async () => {
    testMailbox.clear();
    const emitted: Array<{ room: string; event: string; data: unknown }> = [];
    const app = createApp();
    app.set("io", {
      to: (room: string) => ({
        emit: (event: string, data: unknown) => emitted.push({ room, event, data }),
      }),
    });
    const adminLogin = await request(app)
      .post("/api/auth/login")
      .send({ email: "admin@aegis.local", password: "AegisDemo!2026" })
      .expect(200);
    const authorization = `Bearer ${adminLogin.body.data.token as string}`;

    const created = await request(app)
      .post("/api/admin/users")
      .set("authorization", authorization)
      .send({
        name: "Email Flow User",
        email: emailFlowAddress,
        password: "InitialPass!2026",
      })
      .expect(201);
    const createdId = created.body.data.id as string;
    emailFlowUserId = createdId;
    expect(created.body.data.emailSent).toBe(true);

    const message = testMailbox.all().at(-1);
    expect(message?.to).toBe(emailFlowAddress);
    const link = message?.text.match(/https?:\/\/\S+\/verify-email\?user=[^\s]+/)?.[0];
    expect(link).toBeTruthy();
    const url = new URL(link!);
    const verificationResponse = await request(app)
      .post("/api/auth/email/verify-link")
      .send({ userId: createdId, token: url.searchParams.get("token") });
    expect(verificationResponse.status, JSON.stringify(verificationResponse.body)).toBe(200);
    expect(emitted).toContainEqual(
      expect.objectContaining({ room: "admin", event: "USER_EMAIL_VERIFIED" }),
    );

    await request(app)
      .patch(`/api/admin/users/${createdId}`)
      .set("authorization", authorization)
      .send({ role: "operator", status: "ACTIVE" })
      .expect(200);
    const userLogin = await request(app)
      .post("/api/auth/login")
      .send({ email: emailFlowAddress, password: "InitialPass!2026" })
      .expect(200);
    expect(userLogin.body.data.user).toEqual(
      expect.objectContaining({ role: "operator", mustChangePassword: true }),
    );
  });

  it("persists an alert-linked authorized mission and ordered waypoints", async () => {
    const missions = new MySqlMissionRepository(db);
    const now = new Date().toISOString();
    await workflow.saveDetection({
      id: detectionId,
      missionId: "AG-2026-042",
      class: "person",
      classId: 0,
      className: "person",
      confidence: 0.95,
      needsReview: false,
      activity: "movement_detected",
      source: "image",
      bbox: { x: 1, y: 2, width: 30, height: 40 },
      status: "confirmed_person",
      simulatedLocation: false,
      locationSource: "device_gps",
      accuracyMeters: 10,
      locationTimestamp: now,
      operatorConfirmed: true,
      lat: 22.2954808,
      lng: 73.3604398,
      timestamp: now,
      trackId: "Mission Person",
    });
    await workflow.saveAlert({
      id: missionAlertId,
      missionId: "AG-2026-042",
      detectionId,
      targetId: detectionId,
      severity: "CRITICAL",
      category: "Detection",
      title: "Mission source",
      message: "Verified target",
      latitude: 22.2954808,
      longitude: 73.3604398,
      confidence: 95,
      activity: "movement_detected",
      status: "CREATED",
      createdBy: "OPS-114",
      createdByRole: "operator",
      createdAt: new Date().toISOString(),
      locationSource: "device_gps",
      accuracyMeters: 10,
      locationTimestamp: new Date().toISOString(),
      operatorConfirmed: true,
    });
    await workflow.transitionAlert({
      alertId: missionAlertId,
      requestedStatus: "ACKNOWLEDGED",
      actorId: "OPS-114",
      actorRole: "operator",
    });
    await workflow.transitionAlert({
      alertId: missionAlertId,
      requestedStatus: "ASSIGNED",
      actorId: "CMD-201",
      actorRole: "commander",
      assignedTo: "OPS-114",
    });
    await workflow.transitionAlert({
      alertId: missionAlertId,
      requestedStatus: "IN_PROGRESS",
      actorId: "OPS-114",
      actorRole: "operator",
    });
    const mission = await missions.createFromAlert({
      alertId: missionAlertId,
      name: "Integration rescue mission",
      type: "RESCUE_SUPPLY",
      operationArea: "Vadodara",
      priority: "CRITICAL",
      actorId: "OPS-114",
      actorRole: "operator",
    });
    createdMissionId = mission.id;
    await missions.addWaypoint(
      mission.id,
      { name: "Approach", action: "NAVIGATE", lat: 22.2954, lng: 73.3604, altitude: 50 },
      "OPS-114",
      "operator",
    );
    const ordered = await missions.addWaypoint(
      mission.id,
      { name: "Target", action: "TARGET", lat: 22.3, lng: 73.365, altitude: 45 },
      "OPS-114",
      "operator",
    );
    expect(ordered.map((point) => point.sequence)).toEqual([1, 2]);
    expect((await missions.validateRoute(mission.id, "OPS-114", "operator")).valid).toBe(true);
    const competing = await Promise.allSettled([
      missions.transition(mission.id, "PENDING", "OPS-114", "operator"),
      missions.transition(mission.id, "PENDING", "CMD-201", "commander"),
    ]);
    expect(competing.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(competing.filter((result) => result.status === "rejected")).toHaveLength(1);
    await missions.assign(mission.id, "OPS-114", "CMD-201", "commander");
    await missions.transition(mission.id, "AUTHORIZED", "CMD-201", "commander");
    const restored = await new MySqlMissionRepository(db).get(mission.id);
    expect(restored).toMatchObject({
      id: mission.id,
      status: "AUTHORIZED",
      alertId: missionAlertId,
      assignedTo: "OPS-114",
    });
  });

  it("persists the complete alert lifecycle and rejects concurrent duplicate transitions", async () => {
    const makeAlert = (id: string) => ({
      id,
      missionId: "AG-2026-042",
      detectionId,
      targetId: detectionId,
      severity: "CRITICAL",
      category: "Detection",
      title: "Integration rescue alert",
      message: "Operator verified rescue target",
      latitude: 22.2954808,
      longitude: 73.3604398,
      confidence: 95,
      activity: "movement_detected",
      status: "CREATED",
      createdBy: "OPS-114",
      createdByRole: "operator",
      createdAt: new Date().toISOString(),
      locationSource: "device_gps",
      accuracyMeters: 10,
      locationTimestamp: new Date().toISOString(),
      operatorConfirmed: true,
    });
    await workflow.saveAlert(makeAlert(alertId));
    await workflow.transitionAlert({
      alertId,
      requestedStatus: "ACKNOWLEDGED",
      actorId: "OPS-114",
      actorRole: "operator",
    });
    await workflow.transitionAlert({
      alertId,
      requestedStatus: "ASSIGNED",
      actorId: "CMD-201",
      actorRole: "commander",
      assignedTo: "OPS-114",
    });
    await workflow.transitionAlert({
      alertId,
      requestedStatus: "IN_PROGRESS",
      actorId: "OPS-114",
      actorRole: "operator",
    });
    await workflow.transitionAlert({
      alertId,
      requestedStatus: "RESOLVED",
      actorId: "OPS-114",
      actorRole: "operator",
      note: "Target safely transferred to responders.",
    });
    const freshRepository = new MySqlRescueWorkflowRepository(db);
    expect(await freshRepository.getAlert(alertId)).toMatchObject({
      status: "RESOLVED",
      assignedTo: "OPS-114",
      resolutionNote: "Target safely transferred to responders.",
    });

    await workflow.saveAlert(makeAlert(concurrentAlertId));
    const results = await Promise.allSettled([
      workflow.transitionAlert({
        alertId: concurrentAlertId,
        requestedStatus: "ACKNOWLEDGED",
        actorId: "OPS-114",
        actorRole: "operator",
      }),
      workflow.transitionAlert({
        alertId: concurrentAlertId,
        requestedStatus: "ACKNOWLEDGED",
        actorId: "CMD-201",
        actorRole: "commander",
      }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
  });

  it("stores ISO timestamps in DATETIME columns and restores the decision", async () => {
    const now = new Date().toISOString();
    if (!(await workflow.getDetection(detectionId)))
      await workflow.saveDetection({
        id: detectionId,
        missionId: "AG-2026-042",
        class: "person",
        classId: 0,
        className: "person",
        confidence: 0.95,
        needsReview: false,
        activity: "movement_detected",
        source: "image",
        bbox: { x: 1, y: 2, width: 30, height: 40 },
        status: "awaiting_verification",
        simulatedLocation: false,
        locationSource: "device_gps",
        accuracyMeters: 10,
        locationTimestamp: now,
        operatorConfirmed: true,
        lat: 22.2954808,
        lng: 73.3604398,
        timestamp: now,
        trackId: "Integration Person",
      });
    await workflow.saveDecision(detectionId, "confirmed_person", "OPS-114", now);
    const restored = await workflow.getDetection(detectionId);
    expect(restored).toMatchObject({
      id: detectionId,
      status: "confirmed_person",
      locationSource: "device_gps",
    });
  });

  it("loads bounded administrator detection and alert monitoring lists", async () => {
    const detections = await workflow.listRecentDetections(100);
    const alerts = await workflow.listAllAlerts(100);

    expect(detections.some((item) => item.id === detectionId)).toBe(true);
    expect(alerts.some((item) => item.id === alertId || item.id === missionAlertId)).toBe(true);
    await expect(workflow.listRecentDetections(Number.NaN)).resolves.toBeInstanceOf(Array);
    await expect(workflow.listAllAlerts(10_000)).resolves.toBeInstanceOf(Array);
  });

  it("transactionally deletes suspended accounts while retaining audit history", async () => {
    const admin = await auth.findUserByEmail("admin@aegis.local");
    expect(admin).not.toBeNull();
    const passwordHash = await hash("DeleteTarget!2026", 4);
    for (const id of [deletedUserId, concurrentDeletedUserId]) {
      await db.execute(
        `INSERT INTO users (id,email,password_hash,display_name,role,status,email_verified_at,must_change_password)
         VALUES (?,?,?,?,?,'SUSPENDED',NOW(3),FALSE)`,
        [id, `${id}@example.test`, passwordHash, "Deletion Target", "operator"],
      );
      await db.execute(
        "INSERT INTO auth_sessions (id,user_id,expires_at) VALUES (?,?,DATE_ADD(NOW(3), INTERVAL 1 HOUR))",
        [randomUUID(), id],
      );
      await db.execute(
        `INSERT INTO auth_challenges (id,user_id,purpose,secret_hash,expires_at)
         VALUES (?,?,'PASSWORD_RESET',REPEAT('a',64),DATE_ADD(NOW(3), INTERVAL 1 HOUR))`,
        [randomUUID(), id],
      );
      await db.execute(
        `INSERT INTO audit_events (user_id,role,action,target_id,result,metadata)
         VALUES (?,'operator','HISTORICAL_OPERATION',?,'SUCCESS',JSON_OBJECT('preserve',true))`,
        [id, id],
      );
    }

    await expect(auth.deleteSuspendedUser(deletedUserId, admin!.id)).resolves.toMatchObject({
      userId: deletedUserId,
    });
    expect(await auth.findUserById(deletedUserId)).toBeNull();
    const [privateRows] = await db.query<RowDataPacket[]>(
      `SELECT
        (SELECT COUNT(*) FROM auth_sessions WHERE user_id=?) AS sessions,
        (SELECT COUNT(*) FROM auth_challenges WHERE user_id=?) AS challenges`,
      [deletedUserId, deletedUserId],
    );
    expect(Number(privateRows[0]?.sessions)).toBe(0);
    expect(Number(privateRows[0]?.challenges)).toBe(0);
    const [history] = await db.query<RowDataPacket[]>(
      "SELECT action,user_id AS userId,metadata FROM audit_events WHERE target_id=? ORDER BY id",
      [deletedUserId],
    );
    expect(history.some((event) => event.action === "HISTORICAL_OPERATION")).toBe(true);
    const deletionAudit = history.find((event) => event.action === "USER_DELETED");
    expect(deletionAudit).toBeTruthy();
    expect(deletionAudit.userId).toBe(admin!.id);
    const deletionMetadata =
      typeof deletionAudit.metadata === "string"
        ? JSON.parse(deletionAudit.metadata)
        : deletionAudit.metadata;
    expect(deletionMetadata.previousStatus).toBe("SUSPENDED");

    const concurrent = await Promise.allSettled([
      auth.deleteSuspendedUser(concurrentDeletedUserId, admin!.id),
      auth.deleteSuspendedUser(concurrentDeletedUserId, admin!.id),
    ]);
    expect(concurrent.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(concurrent.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect(await auth.findUserById(concurrentDeletedUserId)).toBeNull();
  });

  it("rejects deletion unless the target is suspended and is not the administrator", async () => {
    const admin = await auth.findUserByEmail("admin@aegis.local");
    const active = await auth.findUserByEmail("operator@aegis.local");
    expect(admin).not.toBeNull();
    expect(active).not.toBeNull();
    await expect(auth.deleteSuspendedUser(active!.id, admin!.id)).rejects.toMatchObject({
      status: 409,
      code: "USER_MUST_BE_SUSPENDED",
    });
    await expect(auth.deleteSuspendedUser(admin!.id, admin!.id)).rejects.toMatchObject({
      status: 403,
      code: "SELF_DELETE_NOT_ALLOWED",
    });
  });

  it("lists audit rows using the schema timestamp column", async () => {
    await auth.audit({
      userId: "ADM-001",
      role: "admin",
      action: "MYSQL_INTEGRATION_TEST",
      result: "SUCCESS",
      metadata: { detectionId },
    });
    const rows = await auth.listAuditEvents(10);
    expect(rows.some((row) => row.action === "MYSQL_INTEGRATION_TEST")).toBe(true);
  });

  it("persists registration, verification, and administrator approval states", async () => {
    const created = await auth.createUser({
      id: userId,
      email: `integration-${userId}@example.com`,
      displayName: "Integration User",
      passwordHash: await hash("StrongIntegration!2026", 4),
    });
    expect(created?.status).toBe("PENDING_EMAIL_VERIFICATION");
    expect(created?.role).toBe("unassigned");
    const otp = "482913";
    const digest = (value: string) =>
      createHmac("sha256", env.JWT_SECRET).update(value).digest("hex");
    await auth.createChallenge({
      id: randomUUID(),
      userId,
      purpose: "EMAIL_VERIFICATION",
      secretHash: digest(otp),
      expiresAt: new Date(Date.now() - 1_000),
    });
    expect(await auth.verifyEmailChallenge(userId, digest(otp), 5)).toBe("EXPIRED");
    await auth.createChallenge({
      id: randomUUID(),
      userId,
      purpose: "EMAIL_VERIFICATION",
      secretHash: digest(otp),
      expiresAt: new Date(Date.now() + 60_000),
    });
    expect(await auth.verifyEmailChallenge(userId, digest("111111"), 2)).toBe("INVALID");
    expect(await auth.verifyEmailChallenge(userId, digest("222222"), 2)).toBe("LOCKED");
    await auth.createChallenge({
      id: randomUUID(),
      userId,
      purpose: "EMAIL_VERIFICATION",
      secretHash: digest(otp),
      expiresAt: new Date(Date.now() + 60_000),
    });
    expect(await auth.verifyEmailChallenge(userId, digest("111111"), 5)).toBe("INVALID");
    expect(await auth.verifyEmailChallenge(userId, digest(otp), 5)).toBe("VERIFIED");
    expect((await auth.findUserById(userId))?.status).toBe("EMAIL_VERIFIED");
    expect(await auth.verifyEmailChallenge(userId, digest(otp), 5)).toBe("INVALID");
    expect(
      await auth.challengeCountSince(userId, "EMAIL_VERIFICATION", new Date(Date.now() - 60_000)),
    ).toBeGreaterThanOrEqual(3);
    expect(await auth.activateWithRole(userId, "operator")).toBe(true);
    expect((await auth.findUserById(userId))?.status).toBe("ACTIVE");
  });
});
