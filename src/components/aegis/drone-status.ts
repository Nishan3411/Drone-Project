import type { MissionState } from "@/lib/mission-types";
import { COURIER_PHASE_LABEL, formatEta, type FleetSnapshot } from "@/services/api/fleet-service";

type Courier = FleetSnapshot["courier"];

/** The scout's flight state in plain words. */
export const MISSION_STATE_LABEL: Record<MissionState, string> = {
  IDLE: "On the ground",
  ACTIVE: "Flying",
  PAUSED: "Holding position",
  RTH: "Returning home",
  MANUAL: "Manual control",
  ABORTED: "Mission aborted",
};

/** Normal flight stays neutral; anything that needs the operator's attention stands out. */
export const MISSION_STATE_TONE: Record<MissionState, "neutral" | "warning" | "critical"> = {
  IDLE: "neutral",
  ACTIVE: "neutral",
  PAUSED: "warning",
  RTH: "warning",
  MANUAL: "warning",
  ABORTED: "critical",
};

/** One line on what the scout is doing, given how many people still wait for help. */
export function scoutHeadline(missionState: MissionState, waiting: number) {
  const people = `${waiting} ${waiting === 1 ? "person" : "people"}`;
  switch (missionState) {
    case "ACTIVE":
      return waiting ? `Watching ${people}, still searching` : "Searching the flooded area";
    case "PAUSED":
      return waiting ? `Holding position, watching ${people}` : "Holding position";
    case "RTH":
      return "Returning home";
    case "MANUAL":
      return "Flown by the operator";
    case "ABORTED":
      return "Mission aborted";
    case "IDLE":
      return "On the ground, ready to search";
  }
}

/** Kits in the courier's bay: on board, or being loaded for the flight about to start. */
export function kitsInBay(courier: Courier) {
  return courier.stops.filter((stop) => stop.status === "ON_BOARD" || stop.status === "LOADING");
}

/** Weight of the kits in the bay, in kg. */
export function bayWeightKg(courier: Courier) {
  const kg = kitsInBay(courier).reduce((sum, stop) => sum + stop.weightKg, 0);
  return Math.round(kg * 10) / 10;
}

/** The person the courier flies to next. */
export function nextCourierStop(courier: Courier) {
  return kitsInBay(courier)[0];
}

const kits = (n: number) => `${n} ${n === 1 ? "kit" : "kits"}`;

/** One sentence on what the courier is doing right now. */
export function courierDetail(courier: Courier): string {
  const next = nextCourierStop(courier);
  switch (courier.phase) {
    case "AT_BASE":
      return courier.queued.length
        ? `${kits(courier.queued.length)} waiting for the next flight`
        : "Waiting at base. It takes off with the kits once a delivery is dispatched";
    case "LOADING":
      return next
        ? `Loading ${kits(kitsInBay(courier).length)}. First drop: ${next.targetId} in ${formatEta(next.etaSeconds ?? 0)}`
        : "Loading the kits";
    case "EN_ROUTE":
      return next
        ? `Next drop: ${next.targetId} in ${formatEta(next.etaSeconds ?? 0)}`
        : COURIER_PHASE_LABEL.EN_ROUTE;
    case "DROPPING":
      return next
        ? `Hovering ${courier.dropAltitudeM} m over ${next.targetId}, releasing the kit`
        : COURIER_PHASE_LABEL.DROPPING;
    case "RETURNING": {
      const dropped = courier.stops.filter((stop) => stop.status === "DELIVERED").length;
      const home = `Home in ${formatEta(courier.homeEtaSeconds)}`;
      return dropped === courier.stops.length
        ? `All kits dropped. ${home}`
        : `${dropped} of ${kits(courier.stops.length)} dropped. ${home}`;
    }
  }
}
