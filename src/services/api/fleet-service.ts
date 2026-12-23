import { apiRequest } from "./api-client";

export type CourierPhase = "AT_BASE" | "LOADING" | "EN_ROUTE" | "DROPPING" | "RETURNING";

export interface CourierStop {
  supplyMissionId: string;
  targetId: string;
  lat: number;
  lng: number;
  payloadName: string;
  weightKg: number;
  status: "LOADING" | "ON_BOARD" | "DELIVERED" | "SKIPPED";
  /** Seconds until the courier is over this person; null once delivered or skipped. */
  etaSeconds: number | null;
  deliveredAt?: string;
}

export interface FleetSnapshot {
  available: true;
  /** Demo flights are compressed by this factor so they fit on stage. */
  timeScale: number;
  base: { lat: number; lng: number };
  scout: { id: string; name: string; role: "SCOUT"; sensors: string };
  courier: {
    id: string;
    name: string;
    role: "DELIVERY";
    phase: CourierPhase;
    lat: number;
    lng: number;
    altitude: number;
    heading: number;
    /** Ground speed now: 0 while it is not flying. */
    speedMps: number;
    cruiseSpeedMps: number;
    cruiseAltitudeM: number;
    /** It hovers this low over a person to release their kit. */
    dropAltitudeM: number;
    battery: number;
    payloadKg: number;
    capacityKg: number;
    sorties: number;
    homeEtaSeconds: number;
    stops: CourierStop[];
    queued: { supplyMissionId: string; targetId: string }[];
  };
}

export type FleetState = FleetSnapshot | { available: false; reason: string };

export const fleetService = {
  get() {
    return apiRequest<{ data: FleetState }>("/fleet").then((response) => response.data);
  },
};

export const COURIER_PHASE_LABEL: Record<CourierPhase, string> = {
  AT_BASE: "Ready at base",
  LOADING: "Loading kits",
  EN_ROUTE: "En route",
  DROPPING: "Dropping kit",
  RETURNING: "Returning to base",
};

/** The courier's stop for a rescue target, if the target's kit is on this sortie. */
export function courierStopFor(fleet: FleetState | null, supplyMissionId: string | undefined) {
  if (!fleet?.available || !supplyMissionId) return undefined;
  return fleet.courier.stops.find((stop) => stop.supplyMissionId === supplyMissionId);
}

export function formatEta(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  return s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s` : `${s} s`;
}

/** One line for a rescue target whose kit is with the courier. */
export function courierStatusFor(
  fleet: FleetState | null,
  supplyMissionId: string | undefined,
): string | undefined {
  if (!fleet?.available || !supplyMissionId) return undefined;
  const { courier } = fleet;
  const stop = courierStopFor(fleet, supplyMissionId);
  if (!stop) {
    if (courier.queued.some((item) => item.supplyMissionId === supplyMissionId))
      return `Waiting for courier ${courier.id} to return for the next sortie`;
    return undefined;
  }
  if (stop.status === "DELIVERED") return `Kit dropped by courier ${courier.id}`;
  if (stop.status === "LOADING") return `Courier ${courier.id} is loading the kit at base`;
  if (courier.phase === "DROPPING" && stop.etaSeconds === 0)
    return `Courier ${courier.id} is over the person, dropping the kit`;
  return `Courier ${courier.id} arriving in ${formatEta(stop.etaSeconds ?? 0)}`;
}
