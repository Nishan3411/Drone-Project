import { describe, expect, it } from "vitest";
import { GEOFENCE, WAYPOINTS } from "../../src/lib/mock-data";
import { stepScout, type ScoutFlight } from "../../src/providers/mock/scout-flight";
import {
  cameraFootprint,
  markWaypoints,
  routeProgress,
  waypointLabels,
} from "../../src/domain/telemetry/flight-route";
import { bearingDegrees, distanceMeters } from "../../src/lib/geo";
import type { MissionState } from "../../src/lib/mission-types";

const start: ScoutFlight = {
  leg: 3,
  telemetry: {
    battery: 78,
    altitude: 84,
    speed: 12,
    verticalSpeed: 0,
    signal: 90,
    satellites: 14,
    distanceHome: 0.8,
    flightTimeSec: 0,
    cpuTemp: 50,
    windSpeed: 4,
    heading: 54,
    lat: 23.0194,
    lng: 72.5668,
  },
};

function fly(from: ScoutFlight, seconds: number, state: MissionState = "ACTIVE") {
  const path = [from];
  for (let i = 0; i < seconds; i += 1) path.push(stepScout(path.at(-1)!, WAYPOINTS, state));
  return path;
}

describe("simulated scout flight", () => {
  it("passes every waypoint, lands at base and takes off again", () => {
    const path = fly(start, 700);
    for (const point of WAYPOINTS)
      expect(Math.min(...path.map((p) => distanceMeters(p.telemetry, point)))).toBeLessThan(60);
    const legs = path.map((p) => p.leg).filter((leg, i, all) => leg !== all[i - 1]);
    expect(legs.slice(0, 7)).toEqual([3, 4, 5, 1, 2, 3, 4]);
  });

  it("moves like an aircraft: no jumps, bounded turns and bank, inside the geofence", () => {
    const path = fly(start, 700);
    const lats = GEOFENCE.map(([lat]) => lat);
    const lngs = GEOFENCE.map(([, lng]) => lng);
    path.slice(1).forEach(({ telemetry: now }, i) => {
      const before = path[i]!.telemetry;
      expect(distanceMeters(before, now)).toBeLessThan(17);
      const turn = Math.abs(((now.heading - before.heading + 540) % 360) - 180);
      expect(turn).toBeLessThanOrEqual(13.01);
      expect(Math.abs(now.roll ?? 0)).toBeLessThan(25);
      expect(now.lat).toBeGreaterThan(Math.min(...lats));
      expect(now.lat).toBeLessThan(Math.max(...lats));
      expect(now.lng).toBeGreaterThan(Math.min(...lngs));
      expect(now.lng).toBeLessThan(Math.max(...lngs));
    });
  });

  it("flies home and stays there on return-to-home, and holds position when paused", () => {
    const home = fly(start, 300, "RTH").at(-1)!.telemetry;
    expect(home.distanceHome).toBe(0);
    expect(home.altitude).toBe(0);
    const held = fly(start, 5, "PAUSED").at(-1)!.telemetry;
    expect([held.lat, held.lng, held.speed]).toEqual([start.telemetry.lat, start.telemetry.lng, 0]);
  });
});

describe("flight route", () => {
  it("measures progress along the route", () => {
    const atStart = routeProgress(WAYPOINTS, 1, WAYPOINTS[0]!);
    expect(atStart.fraction).toBeCloseTo(0);
    const atWp2 = routeProgress(WAYPOINTS, 3, WAYPOINTS[2]!);
    expect(atWp2.flownM).toBeCloseTo(atWp2.markers[2]!);
    expect(atWp2.remainingM + atWp2.flownM).toBeCloseTo(atWp2.totalM);
  });

  it("labels and marks waypoints", () => {
    expect(waypointLabels(WAYPOINTS)).toEqual(["Launch", "WP1", "WP2", "WP3", "WP4", "RTB"]);
    expect(markWaypoints(WAYPOINTS, 2).map((w) => w.status)).toEqual([
      "COMPLETE",
      "COMPLETE",
      "CURRENT",
      "PENDING",
      "PENDING",
      "PENDING",
    ]);
  });

  it("puts the camera footprint ahead of the drone, wider further out", () => {
    const at = { lat: 23.02, lng: 72.56 };
    const [nearLeft, farLeft, farRight, nearRight] = cameraFootprint(at, 80, 90);
    const middle = { lat: (farLeft.lat + farRight.lat) / 2, lng: (farLeft.lng + farRight.lng) / 2 };
    expect(bearingDegrees(at, middle)).toBeCloseTo(90, 0);
    expect(distanceMeters(farLeft, farRight)).toBeGreaterThan(distanceMeters(nearLeft, nearRight));
    expect(farLeft.lat).toBeGreaterThan(farRight.lat);
  });
});
