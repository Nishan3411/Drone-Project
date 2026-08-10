import { describe, expect, it } from "vitest";
import { assertMissionTransition } from "../src/services/mission-workflow";
import { validateMissionRoute } from "../src/services/mission-route";

describe("mission workflow", () => {
  it("allows only explicit transitions", () => {
    for (const pair of [
      ["DRAFT", "PENDING"],
      ["PENDING", "AUTHORIZED"],
      ["AUTHORIZED", "DISPATCHED"],
      ["DISPATCHED", "IN_PROGRESS"],
      ["IN_PROGRESS", "COMPLETED"],
    ] as const)
      expect(() => assertMissionTransition(pair[0], pair[1])).not.toThrow();
    for (const pair of [
      ["DRAFT", "COMPLETED"],
      ["PENDING", "DISPATCHED"],
      ["COMPLETED", "IN_PROGRESS"],
    ] as const)
      expect(() => assertMissionTransition(pair[0], pair[1])).toThrow(
        "Invalid mission state transition",
      );
  });
  it("validates distance, altitude, coordinates and simulated geofence", () => {
    expect(
      validateMissionRoute([
        { lat: 22.29, lng: 73.36, altitude: 50 },
        { lat: 22.3, lng: 73.37, altitude: 60 },
      ]).valid,
    ).toBe(true);
    expect(
      validateMissionRoute([
        { lat: 22.29, lng: 73.36, altitude: 0 },
        { lat: 22.3, lng: 73.37, altitude: 60 },
      ]).code,
    ).toBe("ALTITUDE_VIOLATION");
    expect(
      validateMissionRoute([
        { lat: 23.01, lng: 72.56, altitude: 50 },
        { lat: 23.02, lng: 72.57, altitude: 60 },
      ]).code,
    ).toBe("GEOFENCE_VIOLATION");
  });
});
