import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";

describe("health and safety API", () => {
  const app = createApp();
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
