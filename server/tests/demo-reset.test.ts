import { beforeAll, describe, expect, it } from "vitest";
import supertest from "supertest";
import { createApp } from "../src/app";
import { demoStore } from "../src/store/demo-store";

const app = createApp();

async function token(email: string) {
  const response = await supertest(app)
    .post("/api/auth/login")
    .send({ email, password: "AegisDemo!2026" });
  return response.body.data.token as string;
}

describe("deterministic SIH demo reset", () => {
  let commander = "";
  let operator = "";
  let admin = "";

  beforeAll(async () => {
    [commander, operator, admin] = await Promise.all([
      token("commander@aegis.local"),
      token("operator@aegis.local"),
      token("admin@aegis.local"),
    ]);
  });

  it("requires authentication and the commander operational role", async () => {
    await supertest(app).post("/api/demo/reset").expect(401);
    await supertest(app)
      .post("/api/demo/reset")
      .set("Authorization", `Bearer ${operator}`)
      .expect(403);
    await supertest(app)
      .post("/api/demo/reset")
      .set("Authorization", `Bearer ${admin}`)
      .expect(403);
  });

  it("returns the exact deterministic baseline on three consecutive resets", async () => {
    for (let run = 1; run <= 3; run += 1) {
      demoStore.alerts.push({ id: `stale-alert-${run}` });
      demoStore.detections.push({ id: `stale-detection-${run}` });
      demoStore.commands.push({ id: `stale-command-${run}` });
      demoStore.rescueSupplyMissions.push({ id: `stale-supply-${run}` });
      demoStore.deliveryEvidence.push({ id: `stale-evidence-${run}` });
      demoStore.missions.push({ ...demoStore.missions[0]!, id: `stale-mission-${run}` });

      await supertest(app)
        .post("/api/demo/reset")
        .set("Authorization", `Bearer ${commander}`)
        .expect(200, { data: { reset: true } });

      expect(demoStore.missions).toHaveLength(1);
      expect(demoStore.missions[0]).toMatchObject({ id: "AG-2026-042", status: "ACTIVE" });
      expect(demoStore.waypoints.map((point) => point.id)).toEqual(["HOME", "WP-01", "WP-02"]);
      expect(demoStore.alerts.map((alert) => alert["id"])).toEqual([
        "ALR-2041",
        "ALR-2040",
        "ALR-2039",
        "ALR-2038",
      ]);
      expect(demoStore.detections).toHaveLength(0);
      expect(demoStore.commands).toHaveLength(0);
      expect(demoStore.rescueSupplyMissions).toHaveLength(0);
      expect(demoStore.deliveryEvidence).toHaveLength(0);
      expect(demoStore.auditEvents).toHaveLength(1);
      expect(demoStore.auditEvents[0]).toMatchObject({ action: "DEMO_RESET", result: "SUCCESS" });
    }
  });
});
