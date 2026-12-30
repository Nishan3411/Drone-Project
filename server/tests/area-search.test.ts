import { describe, expect, it } from "vitest";
import { planAreaSearch, searchedStrips } from "../../src/domain/telemetry/area-search";
import { distanceMeters } from "../../src/lib/geo";
import { GEOFENCE, HOME, NO_FLY_ZONE } from "../../src/lib/mock-data";
import type { MissionState, Telemetry } from "../../src/lib/mission-types";
import {
  searchedPercent,
  startAreaSearch,
  stepAreaSearch,
} from "../../src/providers/mock/area-search-flight";
import { rescueIdFor } from "../../src/shared/rescue-id";
import { pointInPolygon } from "../src/services/geofence";

const scout: Telemetry = {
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
};
const corners = (area: [number, number][]) => area.map(([lat, lng]) => ({ lat, lng }));
const options = { home: HOME, area: GEOFENCE, noFlyZone: NO_FLY_ZONE, altitude: 100 };

function run(limit = 12_000) {
  let state = { telemetry: scout, search: startAreaSearch(scout, options) };
  const path = [state];
  while (state.search.phase !== "DONE" && path.length < limit) {
    state = stepAreaSearch(state.telemetry, state.search, "ACTIVE");
    path.push(state);
  }
  return path;
}

describe("whole-area search", () => {
  const path = run();
  const end = path.at(-1)!;

  it("sees almost all of the area, then lands at base", () => {
    expect(end.search.phase).toBe("DONE");
    expect(searchedPercent(end.search)).toBeGreaterThanOrEqual(95);
    expect(distanceMeters(end.telemetry, HOME)).toBeLessThan(1);
    expect(end.telemetry.altitude).toBe(0);
  });

  it("never leaves the area and never enters the no-fly zone", () => {
    const outside = path.filter(({ telemetry: t }) => !pointInPolygon(t, corners(GEOFENCE)));
    const forbidden = path.filter(({ telemetry: t }) => pointInPolygon(t, corners(NO_FLY_ZONE)));
    expect([outside.length, forbidden.length]).toEqual([0, 0]);
  });

  it("goes home for a fresh battery before it runs low, then carries on", () => {
    expect(end.search.flights).toBeGreaterThan(1);
    expect(Math.min(...path.map((p) => p.telemetry.battery))).toBeGreaterThan(20);
    path.slice(1).forEach(({ telemetry }, i) => {
      expect(distanceMeters(path[i]!.telemetry, telemetry)).toBeLessThan(17);
    });
  });

  it("obeys pause and return home, and picks up where it stopped", () => {
    const fly = (from: (typeof path)[number], seconds: number, state: MissionState) => {
      let now = from;
      for (let i = 0; i < seconds; i++) now = stepAreaSearch(now.telemetry, now.search, state);
      return now;
    };
    const midway = path[600]!;
    const held = fly(midway, 30, "PAUSED");
    expect(distanceMeters(held.telemetry, midway.telemetry)).toBe(0);
    const landed = fly(midway, 600, "RTH");
    expect([landed.telemetry.altitude, landed.search.phase]).toEqual([0, "AT_BASE"]);
    const back = fly(landed, 500, "ACTIVE");
    expect(back.search.phase).toBe("SEARCHING");
    expect(back.search.leg).toBeGreaterThanOrEqual(midway.search.leg);
  });

  it("plans any marked area, such as one on the Ganga at Patna", () => {
    const home = { lat: 25.612, lng: 85.14 };
    const area: [number, number][] = [
      [25.608, 85.135],
      [25.63, 85.133],
      [25.632, 85.16],
      [25.61, 85.162],
    ];
    const plan = planAreaSearch({ home, area, noFlyZone: [], altitude: 100 });
    expect(plan.lanes).toBeGreaterThan(10);
    for (const p of plan.route) expect(pointInPolygon(p, corners(area))).toBe(true);
  });

  it("draws the searched ground as closed strips", () => {
    const { plan, seen } = end.search;
    const strips = searchedStrips(plan, seen);
    expect(strips.length).toBeGreaterThan(30);
    for (const ring of strips) expect(ring[0]).toEqual(ring.at(-1));
  });
});

describe("rescue numbers", () => {
  it("never gives two people the same number, even after the scan starts counting again", () => {
    const given: string[] = [];
    for (const track of ["person #01", "person #02", "person #03", "person #01"])
      given.push(rescueIdFor(track, given));
    expect(given).toEqual(["RESCUE-01", "RESCUE-02", "RESCUE-03", "RESCUE-04"]);
  });
});
