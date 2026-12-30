import { bearingDegrees, distanceMeters } from "../../lib/geo";
import type { MissionState, Telemetry, Waypoint } from "../../lib/mission-types";
import { nextDemoRandom } from "./demo-random";

export const CRUISE_MPS = 12.4;
const LANDING_MPS = 5;
/** Percent of a full battery used each second in the air. */
export const BATTERY_PER_S = 0.035;
const TURN_DEG_PER_S = 13;
/** Close enough to a waypoint to turn for the next one. */
export const CAPTURE_M = 45;
export const LAND_M = 12;
/** Below this the crew swaps the battery at base. */
const SWAP_BATTERY_BELOW = 45;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const towards = (value: number, target: number, step: number) =>
  value + clamp(target - value, -step, step);
const wobble = (size: number) => (nextDemoRandom() - 0.5) * size;
const round1 = (value: number) => Math.round(value * 10) / 10;

export interface ScoutFlight {
  telemetry: Telemetry;
  /** Index of the waypoint the scout is flying to. */
  leg: number;
}

/** One second of battery use and instrument noise. */
export function readSensors(telemetry: Telemetry): Telemetry {
  return {
    ...telemetry,
    battery: clamp(telemetry.battery - BATTERY_PER_S, 6, 100),
    signal: clamp(telemetry.signal + wobble(2.4), 72, 99),
    satellites: clamp(Math.round(telemetry.satellites + wobble(1)), 9, 18),
    flightTimeSec: telemetry.flightTimeSec + 1,
    cpuTemp: clamp(telemetry.cpuTemp + wobble(0.4), 42, 74),
    windSpeed: clamp(telemetry.windSpeed + wobble(0.3), 0.4, 13),
  };
}

/** One second of flight towards a place. `height` gives the planned height from the metres left. */
export function flyTowards(
  telemetry: Telemetry,
  sensors: Telemetry,
  target: { lat: number; lng: number },
  { landing, height }: { landing: boolean; height: (left: number) => number },
) {
  const toTarget = distanceMeters(telemetry, target);
  // Turn towards the waypoint, no faster than the airframe allows.
  const error = ((bearingDegrees(telemetry, target) - telemetry.heading + 540) % 360) - 180;
  const turn = clamp(error * 0.6, -TURN_DEG_PER_S, TURN_DEG_PER_S);
  const heading = (telemetry.heading + turn + 360) % 360;
  const wantedSpeed =
    landing && toTarget < 90 ? LANDING_MPS : Math.abs(error) > 60 ? 7 : CRUISE_MPS;
  const speed = clamp(towards(telemetry.speed, wantedSpeed, 1.8) + wobble(0.3), 0, 16);

  const course = ((telemetry.heading + turn / 2) * Math.PI) / 180;
  const travelled = Math.min(speed, toTarget);
  const lat = telemetry.lat + (Math.cos(course) * travelled) / 111_320;
  const lng =
    telemetry.lng +
    (Math.sin(course) * travelled) / (111_320 * Math.cos((telemetry.lat * Math.PI) / 180));

  const left = distanceMeters({ lat, lng }, target);
  const altitude = Math.max(0, towards(telemetry.altitude, height(left), 3.5));

  // A level turn at this speed and rate needs this much bank; flying forward tips the nose down.
  const roll = (Math.atan((speed * ((turn * Math.PI) / 180)) / 9.81) * 180) / Math.PI;
  const pitch = -(speed * 0.55) + (telemetry.speed - speed) * 2;
  return {
    left,
    telemetry: {
      ...sensors,
      lat,
      lng,
      heading,
      speed,
      altitude,
      verticalSpeed: round1(altitude - telemetry.altitude),
      roll: round1(roll),
      pitch: round1(pitch),
    } satisfies Telemetry,
  };
}

/** Standing still, in the air or on the ground. */
export const holdStill = (telemetry: Telemetry): Telemetry => ({
  ...telemetry,
  speed: 0,
  verticalSpeed: 0,
  roll: 0,
  pitch: 0,
});

/**
 * One second of the simulated scout. It flies the search route waypoint by waypoint, banks into
 * its turns, lands at base and takes off again. Paused, manual and aborted hold position; return
 * home flies straight back and lands.
 */
export function stepScout(
  { telemetry, leg }: ScoutFlight,
  route: readonly Waypoint[],
  missionState: MissionState,
): ScoutFlight {
  if (missionState === "IDLE" || route.length < 2) return { telemetry, leg };

  const sensors = readSensors(telemetry);
  const returning = missionState === "RTH";
  const homeLeg = route.length - 1;
  if (missionState !== "ACTIVE" && !returning) return { telemetry: holdStill(sensors), leg };

  const nextLeg = returning ? homeLeg : leg;
  const target = route[nextLeg]!;
  const toTarget = distanceMeters(telemetry, target);

  if (nextLeg === homeLeg && toTarget < LAND_M) {
    const landed: Telemetry = {
      ...telemetry,
      lat: target.lat,
      lng: target.lng,
      altitude: 0,
      speed: 0,
      verticalSpeed: 0,
      roll: 0,
      pitch: 0,
      distanceHome: 0,
      battery: telemetry.battery < SWAP_BATTERY_BELOW ? 100 : telemetry.battery,
    };
    return { telemetry: landed, leg: returning ? homeLeg : 1 };
  }

  const from = route[nextLeg - 1]!;
  const legLength = distanceMeters(from, target) || 1;
  const { telemetry: next, left } = flyTowards(telemetry, sensors, target, {
    landing: nextLeg === homeLeg,
    // Climb and descend evenly between the planned heights of the two waypoints.
    height: (left) =>
      returning
        ? Math.min(telemetry.altitude, left / 4)
        : from.altitude + (target.altitude - from.altitude) * clamp(1 - left / legLength, 0, 1),
  });
  return {
    telemetry: { ...next, distanceHome: distanceMeters(next, route[homeLeg]!) / 1000 },
    leg: nextLeg !== homeLeg && left < CAPTURE_M ? nextLeg + 1 : nextLeg,
  };
}
