import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../src/db/mysql";
import { MySqlAuthRepository } from "../src/repositories/auth-repository";
import { MySqlRescueWorkflowRepository } from "../src/repositories/rescue-workflow-repository";

describe("MySQL persistence integration", () => {
  const workflow = new MySqlRescueWorkflowRepository(db);
  const auth = new MySqlAuthRepository(db);
  const detectionId = `DET-INT-${randomUUID()}`;
  const userId = randomUUID();

  afterAll(async () => {
    await db.execute("DELETE FROM detections WHERE id=?", [detectionId]);
    await db.execute("DELETE FROM users WHERE id=?", [userId]);
    await db.end();
  });

  it("stores ISO timestamps in DATETIME columns and restores the decision", async () => {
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
      role: "operator",
    });
    expect(created?.status).toBe("PENDING_VERIFICATION");
    await auth.markEmailVerified(userId);
    expect((await auth.findUserById(userId))?.status).toBe("PENDING_APPROVAL");
    await auth.updateUser(userId, "operator", "ACTIVE");
    expect((await auth.findUserById(userId))?.status).toBe("ACTIVE");
  });
});
