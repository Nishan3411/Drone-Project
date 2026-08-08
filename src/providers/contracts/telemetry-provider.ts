import type { MissionState, Telemetry } from "@/lib/mission-types";

export interface TelemetryProvider {
  readonly mode: "demo" | "live";
  next(current: Telemetry, missionState: MissionState): Telemetry;
}
