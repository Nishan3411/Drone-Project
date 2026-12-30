import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import supertest from "supertest";
import { createApp } from "../src/app";
import { demoStore } from "../src/store/demo-store";
import { assertAlertTransition, type AlertStatus } from "../src/services/alert-workflow";

const app = createApp();
const missionId = "AG-2026-042";
const seedAlert = (id = "ALR-LIFECYCLE") => {
  const alert = {
    id,
    missionId,
    severity: "CRITICAL",
    category: "Detection",
    title: "Rescue alert",
    message: "Operator-verified person",
    latitude: 23,
    longitude: 72,
    confidence: 96,
    activity: "movement_detected",
    status: "CREATED",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  demoStore.alerts.unshift(alert);
  return alert;
};

describe("alert lifecycle", () => {
  const tokens: Record<string, string> = {};
  beforeAll(async () => {
    for (const role of ["operator", "commander", "admin"]) {
      const response = await supertest(app)
        .post("/api/auth/login")
        .send({ email: `${role}@aegis.local`, password: "AegisDemo!2026" });
      tokens[role] = response.body.data.token;
    }
  });
  beforeEach(() => {
    demoStore.alerts.length = 0;
    demoStore.auditEvents.length = 0;
  });
  const post = (role: string, path: string, body: object = {}) =>
    supertest(app).post(path).set("Authorization", `Bearer ${tokens[role]}`).send(body);

  it("defines legal and illegal transitions", () => {
    const legal: [AlertStatus, AlertStatus][] = [
      ["CREATED", "ACKNOWLEDGED"],
      ["ACKNOWLEDGED", "ASSIGNED"],
      ["ASSIGNED", "IN_PROGRESS"],
      ["IN_PROGRESS", "RESOLVED"],
    ];
    for (const [from, to] of legal) expect(() => assertAlertTransition(from, to)).not.toThrow();
    for (const [from, to] of [
      ["CREATED", "RESOLVED"],
      ["CREATED", "IN_PROGRESS"],
      ["RESOLVED", "IN_PROGRESS"],
      ["RESOLVED", "ACKNOWLEDGED"],
    ] as [AlertStatus, AlertStatus][])
      expect(() => assertAlertTransition(from, to)).toThrow("Invalid alert state transition");
  });

  it("persists the authoritative happy-path metadata and audit events", async () => {
    seedAlert();
    await post("operator", "/api/alerts/ALR-LIFECYCLE/acknowledge").expect(200);
    await post("commander", "/api/alerts/ALR-LIFECYCLE/assign", { operatorId: "OPS-114" }).expect(
      200,
    );
    await post("operator", "/api/alerts/ALR-LIFECYCLE/start").expect(200);
    const resolved = await post("operator", "/api/alerts/ALR-LIFECYCLE/resolve", {
      resolutionNote: "Target supplied and transferred to the rescue team.",
    }).expect(200);
    expect(resolved.body.data).toMatchObject({
      status: "RESOLVED",
      assignedTo: "OPS-114",
      resolutionNote: "Target supplied and transferred to the rescue team.",
    });
    expect(resolved.body.data.acknowledgedAt).toBeTruthy();
    expect(resolved.body.data.assignedAt).toBeTruthy();
    expect(resolved.body.data.startedAt).toBeTruthy();
    expect(resolved.body.data.resolvedAt).toBeTruthy();
    expect(demoStore.auditEvents.map((event) => event.action)).toEqual(
      expect.arrayContaining([
        "ALERT_ACKNOWLEDGED",
        "ALERT_ASSIGNED",
        "ALERT_STARTED",
        "ALERT_RESOLVED",
      ]),
    );
  });

  it("enforces operational RBAC", async () => {
    seedAlert();
    await post("admin", "/api/alerts/ALR-LIFECYCLE/acknowledge").expect(403);
    await post("admin", "/api/alerts/ALR-LIFECYCLE/assign", { operatorId: "OPS-114" }).expect(403);
    await post("admin", "/api/alerts/ALR-LIFECYCLE/resolve", {
      resolutionNote: "This request must always be denied.",
    }).expect(403);
    await post("operator", "/api/alerts/ALR-LIFECYCLE/assign", { operatorId: "OPS-114" }).expect(
      403,
    );
  });

  it("rejects illegal assignment targets and unrelated operators", async () => {
    seedAlert();
    await post("commander", "/api/alerts/ALR-LIFECYCLE/acknowledge").expect(200);
    await post("commander", "/api/alerts/ALR-LIFECYCLE/assign", { operatorId: "ADM-001" }).expect(
      409,
    );
    await post("commander", "/api/alerts/ALR-LIFECYCLE/assign", { operatorId: "MISSING" }).expect(
      409,
    );
  });

  it("allows only one concurrent acknowledgement", async () => {
    seedAlert();
    const responses = await Promise.all([
      post("operator", "/api/alerts/ALR-LIFECYCLE/acknowledge"),
      post("commander", "/api/alerts/ALR-LIFECYCLE/acknowledge"),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
  });

  it("emits lifecycle events to mission and administrator rooms only after success", async () => {
    const emitted: Array<{ room: string; event: string; payload: Record<string, unknown> }> = [];
    app.set("io", {
      to: (room: string) => ({
        emit: (event: string, payload: Record<string, unknown>) =>
          emitted.push({ room, event, payload }),
      }),
    });
    seedAlert("ALR-SOCKET");
    await post("operator", "/api/alerts/ALR-SOCKET/acknowledge").expect(200);
    expect(emitted).toEqual(
      expect.arrayContaining([
        {
          room: `mission:${missionId}`,
          event: "ALERT_ACKNOWLEDGED",
          payload: { alertId: "ALR-SOCKET", missionId, status: "ACKNOWLEDGED" },
        },
        {
          room: "admin",
          event: "ALERT_ACKNOWLEDGED",
          payload: { alertId: "ALR-SOCKET", missionId, status: "ACKNOWLEDGED" },
        },
      ]),
    );
    const count = emitted.length;
    await post("operator", "/api/alerts/ALR-SOCKET/acknowledge").expect(409);
    expect(emitted).toHaveLength(count);
    app.set("io", undefined);
  });
});
