import { describe, expect, it } from "vitest";
import supertest from "supertest";
import { createApp } from "../src/app";
import { demoStore } from "../src/store/demo-store";
import {
  assertAuthorizationValid,
  assertTransition,
  calculatePayloadWeight,
  SupplyWorkflowError,
} from "../src/services/supply-workflow";

describe("supply workflow safety rules", () => {
  it("calculates payload weight and accepts capacity-safe quantities", () => {
    expect(calculatePayloadWeight("food", 4, 10)).toMatchObject({
      quantity: 4,
      unitWeightKg: 2,
      totalWeightKg: 8,
      capacityKg: 10,
    });
  });

  it.each([0, -1, 1.5, 101])("rejects invalid quantity %s", (quantity) => {
    expect(() => calculatePayloadWeight("food", quantity, 10)).toThrow(SupplyWorkflowError);
  });

  it("rejects payloads exceeding drone capacity", () => {
    expect(() => calculatePayloadWeight("rescue_kit", 4, 10)).toThrow(
      "Payload exceeds drone capacity",
    );
  });

  it("permits only the defined state-machine progression", () => {
    expect(() => assertTransition("PENDING", "AUTHORIZED")).not.toThrow();
    expect(() => assertTransition("AUTHORIZED", "DISPATCHED")).not.toThrow();
    expect(() => assertTransition("DISPATCHED", "DELIVERED")).not.toThrow();
    expect(() => assertTransition("PENDING", "DELIVERED")).toThrow(
      "cannot transition from PENDING to DELIVERED",
    );
  });

  it("rejects expired authorization", () => {
    expect(() =>
      assertAuthorizationValid("2026-01-01T00:00:00.000Z", new Date("2026-01-02")),
    ).toThrow("authorization has expired");
  });

  it("lets a commander approve again after the approval ran out, but not before", async () => {
    const app = createApp();
    const token = (
      await supertest(app)
        .post("/api/auth/login")
        .send({ email: "commander@aegis.local", password: "AegisDemo!2026" })
    ).body.data.token as string;
    const act = (action: string, body: object = {}) =>
      supertest(app)
        .post(`/api/rescue-supply-missions/SUP-EXPIRY/${action}`)
        .set("Authorization", `Bearer ${token}`)
        .send(body);
    const mission: Record<string, unknown> = {
      id: "SUP-EXPIRY",
      missionId: "AG-2026-042",
      targetId: "RESCUE-EXPIRY",
      confidence: 60,
      status: "PENDING",
    };
    demoStore.rescueSupplyMissions.push(mission);
    try {
      const justification = "Person visibly stranded on a vehicle";
      await act("authorize").expect(409);
      await act("authorize", { justification }).expect(200);
      await act("authorize", { justification }).expect(409);

      mission["authorizationExpiresAt"] = new Date(Date.now() - 1000).toISOString();
      expect((await act("dispatch").expect(409)).body.error.code).toBe("AUTHORIZATION_EXPIRED");
      // Approving again needs a reason, just like the first time.
      await act("authorize").expect(409);
      await act("authorize", { justification }).expect(200);
      expect(Date.parse(String(mission["authorizationExpiresAt"]))).toBeGreaterThan(Date.now());
    } finally {
      demoStore.rescueSupplyMissions.splice(demoStore.rescueSupplyMissions.indexOf(mission), 1);
    }
  });
});
