import supertest from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";

describe("health and safety API", () => {
  const app = createApp();
  const agent = supertest.agent(app);
  const request = (_app: typeof app) => agent;
  beforeAll(async () => {
    const login = await supertest(app).post("/api/auth/login").send({
      email: "commander@aegis.local",
      password: "AegisDemo!2026",
    });
    agent.set("Authorization", `Bearer ${login.body.data.token}`);
  });
  it("reports liveness", async () => {
    const response = await request(app).get("/health/live");
    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ok");
  });
  it("rejects unsafe payload authorization evidence", async () => {
    const response = await request(app)
      .post("/api/payload-authorizations")
      .send({ missionId: "AG-2026-042", payloadId: "PL-01", targetId: "TGT-0842", confidence: 70 });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });
});
