import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import supertest from "supertest";
import { createApp } from "../src/app";
import { demoStore } from "../src/store/demo-store";

const app = createApp();
const alertId = "ALR-MISSION-API";
const tokens: Record<string, string> = {};
describe("mission management API", () => {
  beforeAll(async () => {
    for (const role of ["operator", "commander", "observer", "admin"]) {
      const response = await supertest(app)
        .post("/api/auth/login")
        .send({ email: `${role}@aegis.local`, password: "AegisDemo!2026" });
      tokens[role] = response.body.data.token;
    }
  });
  beforeEach(() => {
    demoStore.missions = demoStore.missions.filter((m) => !(m as Record<string, unknown>).alertId);
    demoStore.waypoints = demoStore.waypoints.filter(
      (w) => !w.missionId.startsWith("AG-") || w.missionId === "AG-2026-042",
    );
    demoStore.alerts = demoStore.alerts.filter((a) => a.id !== alertId);
    demoStore.alerts.unshift({
      id: alertId,
      missionId: "AG-2026-042",
      severity: "CRITICAL",
      category: "Detection",
      title: "Mission source",
      message: "Verified target",
      latitude: 22.29,
      longitude: 73.36,
      status: "IN_PROGRESS",
      createdAt: new Date().toISOString(),
    });
  });
  const post = (role: string, path: string, body: object = {}) =>
    supertest(app).post(path).set("Authorization", `Bearer ${tokens[role]}`).send(body);
  it("creates, plans, validates, assigns and authorizes a mission", async () => {
    const created = await post("operator", "/api/missions", {
      alertId,
      name: "Rescue mission",
      type: "RESCUE_SUPPLY",
      operationArea: "Vadodara",
      priority: "CRITICAL",
    }).expect(201);
    const id = created.body.data.id;
    await post("operator", `/api/missions/${id}/waypoints`, {
      name: "Approach",
      action: "NAVIGATE",
      lat: 22.2954,
      lng: 73.3604,
      altitude: 50,
    }).expect(201);
    const second = await post("operator", `/api/missions/${id}/waypoints`, {
      name: "Target",
      action: "TARGET",
      lat: 22.3,
      lng: 73.365,
      altitude: 45,
    }).expect(201);
    expect(second.body.data.map((point: { sequence: number }) => point.sequence)).toEqual([1, 2]);
    await post("operator", `/api/missions/${id}/validate-route`).expect(200);
    await post("operator", `/api/missions/${id}/submit`).expect(200);
    await post("commander", `/api/missions/${id}/assign`, { operatorId: "OPS-114" }).expect(200);
    const authorized = await post("commander", `/api/missions/${id}/authorize`).expect(200);
    expect(authorized.body.data.status).toBe("AUTHORIZED");
    await post("commander", `/api/missions/${id}/dispatch`).expect(503);
  });
  it("rejects missing alerts, duplicate missions, malformed waypoints and read-only roles", async () => {
    await post("operator", "/api/missions", {
      alertId: "MISSING",
      name: "Bad mission",
      type: "RESCUE",
      operationArea: "Area",
      priority: "HIGH",
    }).expect(404);
    const created = await post("operator", "/api/missions", {
      alertId,
      name: "Rescue mission",
      type: "RESCUE",
      operationArea: "Area",
      priority: "HIGH",
    }).expect(201);
    await post("operator", "/api/missions", {
      alertId,
      name: "Duplicate mission",
      type: "RESCUE",
      operationArea: "Area",
      priority: "HIGH",
    }).expect(409);
    for (const role of ["observer", "admin"])
      await post(role, `/api/missions/${created.body.data.id}/waypoints`, {
        name: "Denied",
        action: "NAVIGATE",
        lat: 22,
        lng: 73,
        altitude: 40,
      }).expect(403);
    await post("operator", `/api/missions/${created.body.data.id}/waypoints`, {
      name: "Invalid",
      action: "NAVIGATE",
      lat: 200,
      lng: 73,
      altitude: 0,
    }).expect(400);
  });
});
