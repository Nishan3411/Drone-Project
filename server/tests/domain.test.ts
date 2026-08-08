import { describe, expect, it } from "vitest";
import { detectionIngestSchema } from "../src/services/ai-adapter";
import { pointInPolygon } from "../src/services/geofence";
import { authorizationRequestSchema } from "../src/services/payload-safety";

describe("mission safety domain", () => {
  it("validates a point inside a geofence", () => {
    const polygon = [
      { lat: 0, lng: 0 },
      { lat: 0, lng: 10 },
      { lat: 10, lng: 10 },
      { lat: 10, lng: 0 },
    ];
    expect(pointInPolygon({ lat: 5, lng: 5 }, polygon)).toBe(true);
    expect(pointInPolygon({ lat: 12, lng: 5 }, polygon)).toBe(false);
  });
  it("rejects non-normalized AI boxes", () => {
    expect(() =>
      detectionIngestSchema.parse({
        id: "D1",
        missionId: "M1",
        label: "Human",
        confidence: 95,
        status: "TRACKING",
        priority: "HIGH",
        lat: 1,
        lng: 1,
        box: { x: 2, y: 0, w: 1, h: 1 },
        modelVersion: "test",
        recordedAt: new Date().toISOString(),
      }),
    ).toThrow();
  });
  it("requires every payload safety interlock", () => {
    expect(() =>
      authorizationRequestSchema.parse({
        missionId: "M1",
        payloadId: "P1",
        targetId: "D1",
        confidence: 95,
        tracking: true,
        locationVerified: true,
        geofenceClear: false,
        groundClear: true,
        weatherSafe: true,
      }),
    ).toThrow();
  });
});
