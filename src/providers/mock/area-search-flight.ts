import { lookDown, planAreaSearch, type SearchPlan } from "../../domain/telemetry/area-search";
import { distanceMeters } from "../../lib/geo";
import type { MissionState, Telemetry } from "../../lib/mission-types";
import {
  BATTERY_PER_S,
  CAPTURE_M,
  CRUISE_MPS,
  LAND_M,
  flyTowards,
  holdStill,
  readSensors,
} from "./scout-flight";

type LatLng = { lat: number; lng: number };

/** A whole-area search takes most of an hour in real life, so the demo plays it faster. */
export const AREA_SEARCH_TIME_SCALE = 10;
/** Battery the scout must still have when it lands. */
const RESERVE_PERCENT = 25;
const BATTERY_SWAP_S = 90;

export interface AreaSearch {
  plan: SearchPlan;
  /**
   * SEARCHING: flying the lanes. TO_BASE: going home for a battery, on the operator's order, or
   * because the search is over. AT_BASE: battery change. TO_AREA: flying back to where it broke
   * off. DONE: landed, everything flown.
   */
  phase: "SEARCHING" | "TO_BASE" | "AT_BASE" | "TO_AREA" | "DONE";
  /** Index in the plan's route of the point the scout is flying to, or will continue to. */
  leg: number;
  /** The way still to fly while it is off the lanes. */
  path: LatLng[];
  /** Where it broke off the search; null while searching. */
  resumeAt: LatLng | null;
  groundSeconds: number;
  /** Take-offs so far. */
  flights: number;
  seen: Uint8Array;
  seenCount: number;
}

export function startAreaSearch(
  scout: Telemetry,
  options: Parameters<typeof planAreaSearch>[0],
): AreaSearch {
  const plan = planAreaSearch(options);
  const first = plan.route[1]!;
  return {
    plan,
    phase: "TO_AREA",
    leg: 1,
    path: plan.path(scout, first),
    resumeAt: { lat: first.lat, lng: first.lng },
    groundSeconds: 0,
    flights: 1,
    seen: new Uint8Array(plan.cells.centers.length),
    seenCount: 0,
  };
}

/** Whole percent of the area the camera has seen. 100 only when nothing is left. */
export const searchedPercent = ({ seen, seenCount }: AreaSearch) =>
  Math.floor((seenCount / Math.max(1, seen.length)) * 100);

const home = (search: AreaSearch) => search.plan.route[0]!;

function goHome(search: AreaSearch, from: LatLng, resumeAt: LatLng | null): AreaSearch {
  return { ...search, phase: "TO_BASE", path: search.plan.path(from, home(search)), resumeAt };
}

/** One second of the search. */
export function stepAreaSearch(
  telemetry: Telemetry,
  search: AreaSearch,
  missionState: MissionState,
): { telemetry: Telemetry; search: AreaSearch } {
  const returning = missionState === "RTH";
  if (search.phase === "DONE" || missionState === "IDLE")
    return { telemetry: holdStill(telemetry), search };

  if (search.phase === "AT_BASE") {
    const groundSeconds = search.groundSeconds + 1;
    if (returning || missionState !== "ACTIVE" || groundSeconds < BATTERY_SWAP_S)
      return { telemetry: holdStill(telemetry), search: { ...search, groundSeconds } };
    const resumeAt = search.resumeAt!;
    return {
      telemetry: { ...telemetry, battery: 100 },
      search: {
        ...search,
        phase: "TO_AREA",
        path: search.plan.path(telemetry, resumeAt),
        flights: search.flights + 1,
      },
    };
  }

  const sensors = readSensors(telemetry);
  if (missionState !== "ACTIVE" && !returning) return { telemetry: holdStill(sensors), search };

  let now = search;
  if (now.phase !== "TO_BASE") {
    const wayHome = pathLength(telemetry, now.plan.path(telemetry, home(now)));
    const needed = (wayHome / CRUISE_MPS) * BATTERY_PER_S + RESERVE_PERCENT;
    if (returning || telemetry.battery <= needed)
      now = goHome(now, telemetry, now.resumeAt ?? { lat: telemetry.lat, lng: telemetry.lng });
  }

  const height = now.plan.route[1]!.altitude;
  const onLanes = now.phase === "SEARCHING";
  const target = onLanes ? now.plan.route[now.leg]! : now.path[0]!;
  const landing = now.phase === "TO_BASE" && now.path.length === 1;

  if (landing && distanceMeters(telemetry, target) < LAND_M) {
    const landed = { ...holdStill(telemetry), lat: target.lat, lng: target.lng };
    return {
      telemetry: { ...landed, altitude: 0, distanceHome: 0 },
      search: { ...now, phase: now.resumeAt ? "AT_BASE" : "DONE", path: [], groundSeconds: 0 },
    };
  }

  const { telemetry: flown, left } = flyTowards(telemetry, sensors, target, {
    landing,
    height: (metres) => (landing ? Math.min(height, metres / 4) : height),
  });
  const next: Telemetry = { ...flown, distanceHome: distanceMeters(flown, home(now)) / 1000 };

  const seen = now.seen.slice();
  const added = lookDown(now.plan, seen, next);
  if (added) now = { ...now, seen, seenCount: now.seenCount + added };

  if (left < CAPTURE_M && !landing) {
    if (onLanes) {
      const leg = now.leg + 1;
      now = { ...now, leg };
      // The last lane is flown: only the way home is left.
      if (leg === now.plan.route.length - 1) now = goHome(now, next, null);
    } else if (now.path.length > 1) now = { ...now, path: now.path.slice(1) };
    else now = { ...now, phase: "SEARCHING", path: [], resumeAt: null };
  }
  return { telemetry: next, search: now };
}

function pathLength(from: LatLng, path: readonly LatLng[]) {
  return path.reduce((sum, p, i) => sum + distanceMeters(path[i - 1] ?? from, p), 0);
}
