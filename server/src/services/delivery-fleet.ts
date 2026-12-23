import { randomUUID } from "node:crypto";
import type { Server } from "socket.io";
import { env } from "../config/env";
import { appendEvent, demoStore } from "../store/demo-store";

/**
 * Two-drone rescue fleet for demo mode.
 *
 * - The SCOUT (AEGIS-D01) carries the camera. It keeps searching and its video feeds the AI,
 *   which turns each person it sees into a GPS location.
 * - The COURIER (AEGIS-D02) waits at base with the supply kits. When the commander dispatches
 *   supply missions, it loads every kit that fits its payload bay, flies the shortest route
 *   through the drop points, releases each kit and returns to base.
 *
 * The simulation is driven by timestamps, not ticks, so its state is exact whenever it is read
 * and tests can step the clock. Flight time is compressed by DEMO_TIME_SCALE so a 1.4 km leg
 * takes seconds on stage instead of minutes; the snapshot reports the scale so the UI can say so.
 */

export const SCOUT_ID = "AEGIS-D01";
export const COURIER_ID = "AEGIS-D02";
export const FLEET_BASE = { lat: 23.0148, lng: 72.5602 } as const;
export const COURIER_SPEED_MPS = 15;
export const DEMO_TIME_SCALE = 6;
const CRUISE_ALTITUDE_M = 60;
const DROP_ALTITUDE_M = 15;
export const LOAD_MS = 2500;
export const DROP_MS = 3000;
/** Battery used per kilometre flown, in percent. */
const BATTERY_PER_KM = 4;

export type CourierPhase = "AT_BASE" | "LOADING" | "EN_ROUTE" | "DROPPING" | "RETURNING";

interface Point {
  lat: number;
  lng: number;
}

interface Stop extends Point {
  supplyMissionId: string;
  missionId: string;
  targetId: string;
  payloadName: string;
  weightKg: number;
  status: "ON_BOARD" | "DELIVERED" | "SKIPPED";
  deliveredAt?: string;
}

interface Leg {
  from: Point;
  to: Point;
  startedAt: number;
  durationMs: number;
}

interface CourierState {
  phase: CourierPhase;
  position: Point;
  /** Battery at the start of the current leg (or now, when not flying). */
  battery: number;
  phaseStartedAt: number;
  leg: Leg | null;
  stops: Stop[];
  /** Supply missions dispatched but not yet loaded, oldest first. */
  queue: string[];
  sorties: number;
}

let now: () => number = () => Date.now();
let io: Server | undefined;
let timer: NodeJS.Timeout | undefined;
let state: CourierState = initialState();

function initialState(): CourierState {
  return {
    phase: "AT_BASE",
    position: { ...FLEET_BASE },
    battery: 100,
    phaseStartedAt: now(),
    leg: null,
    stops: [],
    queue: [],
    sorties: 0,
  };
}

export function distanceM(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function headingDeg(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const y = Math.sin((b.lng - a.lng) * rad) * Math.cos(b.lat * rad);
  const x =
    Math.cos(a.lat * rad) * Math.sin(b.lat * rad) -
    Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lng - a.lng) * rad);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Wall-clock time the courier needs for a leg, after demo compression. */
export function legDurationMs(from: Point, to: Point) {
  return Math.max(1500, (distanceM(from, to) / (COURIER_SPEED_MPS * DEMO_TIME_SCALE)) * 1000);
}

function legBattery(leg: Leg) {
  return (distanceM(leg.from, leg.to) / 1000) * BATTERY_PER_KM;
}

function supplyMission(id: string) {
  return demoStore.rescueSupplyMissions.find((item) => item.id === id);
}

function stopFor(mission: Record<string, unknown>): Stop {
  return {
    supplyMissionId: String(mission.id),
    missionId: String(mission.missionId),
    targetId: String(mission.targetId),
    payloadName: String(mission.payloadName ?? "Supply kit"),
    weightKg: Number(mission.totalWeightKg ?? 0),
    lat: Number(mission.lat),
    lng: Number(mission.lng),
    status: "ON_BOARD",
  };
}

/** Dispatched missions waiting for the courier, oldest first. */
function queuedStops() {
  return state.queue
    .map((id) => supplyMission(id))
    .filter((m): m is Record<string, unknown> => !!m && String(m.status) === "DISPATCHED")
    .map(stopFor);
}

function isStillDispatched(id: string) {
  return String(supplyMission(id)?.status) === "DISPATCHED";
}

/** Nearest-neighbour route through the drop points, starting from base. */
function orderStops(stops: Stop[]) {
  const remaining = [...stops];
  const ordered: Stop[] = [];
  let from: Point = FLEET_BASE;
  while (remaining.length) {
    let best = 0;
    for (let i = 1; i < remaining.length; i++)
      if (distanceM(from, remaining[i]!) < distanceM(from, remaining[best]!)) best = i;
    const [next] = remaining.splice(best, 1);
    ordered.push(next!);
    from = next!;
  }
  return ordered;
}

function emit(type: string, data: unknown, missionId?: string) {
  if (!io) return;
  (missionId ? io.to(`mission:${missionId}`) : io).emit(type, data);
}

function startLeg(to: Point, at: number) {
  state.leg = {
    from: { ...state.position },
    to,
    startedAt: at,
    durationMs: legDurationMs(state.position, to),
  };
  state.phaseStartedAt = at;
}

function finishLeg(at: number) {
  const leg = state.leg!;
  state.battery = Math.max(0, state.battery - legBattery(leg));
  state.position = { ...leg.to };
  state.leg = null;
  state.phaseStartedAt = at;
}

function nextStop() {
  return state.stops.find((stop) => stop.status === "ON_BOARD");
}

/** Flies to the next kit still to deliver, or home when none is left. */
function headOn(at: number) {
  let stop = nextStop();
  // A kit whose mission was completed, failed or cancelled meanwhile stays on board.
  while (stop && !isStillDispatched(stop.supplyMissionId)) {
    stop.status = "SKIPPED";
    stop = nextStop();
  }
  if (stop) {
    state.phase = "EN_ROUTE";
    startLeg(stop, at);
  } else {
    state.phase = "RETURNING";
    startLeg(FLEET_BASE, at);
  }
}

function loadSortie(at: number) {
  let loadedKg = 0;
  const loaded: Stop[] = [];
  const waiting: string[] = [];
  for (const stop of queuedStops()) {
    if (loaded.length && loadedKg + stop.weightKg > env.DRONE_PAYLOAD_CAPACITY_KG) {
      waiting.push(stop.supplyMissionId);
      continue;
    }
    loadedKg += stop.weightKg;
    loaded.push(stop);
  }
  state.queue = waiting;
  if (!loaded.length) {
    state.phase = "AT_BASE";
    state.phaseStartedAt = at;
    return;
  }
  state.stops = orderStops(loaded);
  state.sorties += 1;
  const missionId = state.stops[0]!.missionId;
  appendEvent(
    missionId,
    "COURIER_DEPARTED",
    {
      droneId: COURIER_ID,
      payloadKg: loadedKg,
      route: state.stops.map((stop) => stop.targetId),
    },
    COURIER_ID,
  );
  emit("fleet:courier", { type: "DEPARTED", droneId: COURIER_ID }, missionId);
  headOn(at);
}

function deliver(stop: Stop) {
  const mission = supplyMission(stop.supplyMissionId);
  if (!mission || String(mission.status) !== "DISPATCHED") {
    stop.status = "SKIPPED";
    return;
  }
  const deliveredAt = new Date(now()).toISOString();
  Object.assign(mission, {
    status: "DELIVERED",
    deliveredAt,
    deliveredBy: COURIER_ID,
    dropLat: stop.lat,
    dropLng: stop.lng,
  });
  stop.status = "DELIVERED";
  stop.deliveredAt = deliveredAt;
  demoStore.deliveryEvidence.push({
    id: randomUUID(),
    ...mission,
    finalStatus: "DELIVERED",
    simulation: true,
  });
  appendEvent(stop.missionId, "SUPPLY_MISSION_DELIVERED", mission, COURIER_ID);
  demoStore.alerts.unshift({
    id: randomUUID(),
    missionId: stop.missionId,
    severity: "INFO",
    category: "Payload",
    title: `SUPPLIES DELIVERED - ${stop.targetId}`,
    message: `Courier ${COURIER_ID} released the ${stop.payloadName.toLowerCase()} over ${stop.targetId}.`,
    latitude: stop.lat,
    longitude: stop.lng,
    status: "RESOLVED",
    createdBy: COURIER_ID,
    createdByRole: "system",
    createdAt: deliveredAt,
  });
  emit("supply:mission", { type: "SUPPLY_MISSION_DELIVERED", data: mission }, stop.missionId);
}

/** Moves the simulation forward to the current time, firing every event on the way. */
export function advanceFleet() {
  const t = now();
  for (let guard = 0; guard < 100; guard++) {
    switch (state.phase) {
      case "AT_BASE":
        if (!state.queue.length) return stopTimerIfIdle();
        state.phase = "LOADING";
        state.phaseStartedAt = t;
        state.battery = 100; // fresh battery swapped in while the kits are loaded
        continue;
      case "LOADING": {
        const doneAt = state.phaseStartedAt + LOAD_MS;
        if (t < doneAt) return;
        loadSortie(doneAt);
        continue;
      }
      case "EN_ROUTE": {
        const leg = state.leg!;
        const doneAt = leg.startedAt + leg.durationMs;
        if (t < doneAt) return;
        finishLeg(doneAt);
        state.phase = "DROPPING";
        continue;
      }
      case "DROPPING": {
        const doneAt = state.phaseStartedAt + DROP_MS;
        if (t < doneAt) return;
        const stop = nextStop();
        if (stop) deliver(stop);
        headOn(doneAt);
        continue;
      }
      case "RETURNING": {
        const leg = state.leg!;
        const doneAt = leg.startedAt + leg.durationMs;
        if (t < doneAt) return;
        finishLeg(doneAt);
        const missionId = state.stops[0]?.missionId;
        if (missionId)
          appendEvent(missionId, "COURIER_RETURNED", { droneId: COURIER_ID }, COURIER_ID);
        state.stops = [];
        state.phase = "AT_BASE";
        continue;
      }
    }
  }
}

function stopTimerIfIdle() {
  if (timer && state.phase === "AT_BASE" && !state.queue.length) {
    clearInterval(timer);
    timer = undefined;
  }
}

function ensureTimer() {
  if (timer) return;
  timer = setInterval(() => {
    try {
      advanceFleet();
    } catch (error) {
      console.error("Delivery fleet simulation failed", error);
    }
  }, 250);
  timer.unref();
}

/** Hands a dispatched supply mission to the courier. Kits dispatched while it is loading join this sortie. */
export function enqueueDelivery(supplyMissionId: string, server?: Server) {
  if (server) io = server;
  advanceFleet();
  if (!state.queue.includes(supplyMissionId)) state.queue.push(supplyMissionId);
  const mission = supplyMission(supplyMissionId);
  if (mission) Object.assign(mission, { assignedDroneId: COURIER_ID });
  advanceFleet();
  ensureTimer();
}

export function resetFleet() {
  if (timer) clearInterval(timer);
  timer = undefined;
  state = initialState();
}

/** Test hook: replaces the clock. Pass nothing to restore real time. */
export function setFleetClock(clock?: () => number) {
  now = clock ?? (() => Date.now());
  state.phaseStartedAt = now();
}

function livePosition(t: number) {
  const leg = state.leg;
  if (!leg) return { position: state.position, battery: state.battery, heading: 0, progress: 1 };
  const progress = Math.min(1, Math.max(0, (t - leg.startedAt) / leg.durationMs));
  return {
    position: {
      lat: leg.from.lat + (leg.to.lat - leg.from.lat) * progress,
      lng: leg.from.lng + (leg.to.lng - leg.from.lng) * progress,
    },
    battery: state.battery - legBattery(leg) * progress,
    heading: headingDeg(leg.from, leg.to),
    progress,
  };
}

/** Wall-clock seconds until the courier reaches each remaining stop, and base. */
function etas(t: number) {
  const result = new Map<string, number>();
  let clock = t;
  let from: Point = state.position;
  if (state.phase === "LOADING") clock = state.phaseStartedAt + LOAD_MS;
  if (state.leg) {
    clock = state.leg.startedAt + state.leg.durationMs;
    from = state.leg.to;
  }
  const pending = state.stops.filter((stop) => stop.status === "ON_BOARD");
  if (state.phase === "LOADING") {
    // Kits are loaded at the end of the loading phase; show the route they will fly.
    for (const stop of orderStops(queuedStops())) {
      clock += legDurationMs(from, stop);
      result.set(stop.supplyMissionId, Math.max(0, (clock - t) / 1000));
      clock += DROP_MS;
      from = stop;
    }
  } else {
    for (const [index, stop] of pending.entries()) {
      const arrivingNow = index === 0 && state.phase === "EN_ROUTE";
      if (state.phase === "DROPPING" && index === 0) {
        result.set(stop.supplyMissionId, 0);
        clock = state.phaseStartedAt + DROP_MS;
        continue;
      }
      if (!arrivingNow) clock += legDurationMs(from, stop);
      result.set(stop.supplyMissionId, Math.max(0, (clock - t) / 1000));
      clock += DROP_MS;
      from = stop;
    }
  }
  const homeSeconds =
    state.phase === "AT_BASE"
      ? 0
      : state.phase === "RETURNING"
        ? Math.max(0, (clock - t) / 1000)
        : Math.max(0, (clock + legDurationMs(from, FLEET_BASE) - t) / 1000);
  return { stops: result, homeSeconds };
}

export function fleetSnapshot() {
  advanceFleet();
  const t = now();
  const live = livePosition(t);
  const eta = etas(t);
  const flying = state.phase === "EN_ROUTE" || state.phase === "RETURNING";
  const onBoard = state.stops.filter((stop) => stop.status === "ON_BOARD");
  const payloadKg = onBoard.reduce((sum, stop) => sum + stop.weightKg, 0);
  const loadingQueue = state.phase === "LOADING";
  return {
    available: true,
    timeScale: DEMO_TIME_SCALE,
    base: FLEET_BASE,
    scout: {
      id: SCOUT_ID,
      name: "Scout",
      role: "SCOUT" as const,
      sensors: "EO camera · on-device AI",
    },
    courier: {
      id: COURIER_ID,
      name: "Courier",
      role: "DELIVERY" as const,
      phase: state.phase,
      lat: live.position.lat,
      lng: live.position.lng,
      altitude:
        state.phase === "DROPPING"
          ? DROP_ALTITUDE_M
          : flying
            ? CRUISE_ALTITUDE_M * Math.min(1, live.progress * 6, (1 - live.progress) * 6 + 0.25)
            : 0,
      heading: live.heading,
      speedMps: flying ? COURIER_SPEED_MPS : 0,
      cruiseSpeedMps: COURIER_SPEED_MPS,
      cruiseAltitudeM: CRUISE_ALTITUDE_M,
      dropAltitudeM: DROP_ALTITUDE_M,
      battery: Math.round(live.battery * 10) / 10,
      payloadKg,
      capacityKg: env.DRONE_PAYLOAD_CAPACITY_KG,
      sorties: state.sorties,
      homeEtaSeconds: Math.round(eta.homeSeconds),
      stops: [
        ...state.stops.map((stop) => ({
          supplyMissionId: stop.supplyMissionId,
          targetId: stop.targetId,
          lat: stop.lat,
          lng: stop.lng,
          payloadName: stop.payloadName,
          weightKg: stop.weightKg,
          status: stop.status,
          etaSeconds:
            stop.status === "ON_BOARD"
              ? Math.round(eta.stops.get(stop.supplyMissionId) ?? 0)
              : null,
          ...(stop.deliveredAt ? { deliveredAt: stop.deliveredAt } : {}),
        })),
        ...(loadingQueue
          ? queuedStops().map((stop) => ({
              supplyMissionId: stop.supplyMissionId,
              targetId: stop.targetId,
              lat: stop.lat,
              lng: stop.lng,
              payloadName: stop.payloadName,
              weightKg: stop.weightKg,
              status: "LOADING" as const,
              etaSeconds: Math.round(eta.stops.get(stop.supplyMissionId) ?? 0),
            }))
          : []),
      ],
      queued: loadingQueue
        ? []
        : queuedStops().map((stop) => ({
            supplyMissionId: stop.supplyMissionId,
            targetId: stop.targetId,
          })),
    },
  };
}

export type FleetSnapshot = ReturnType<typeof fleetSnapshot>;
