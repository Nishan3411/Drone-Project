import { describe, expect, it } from "vitest";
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
});
