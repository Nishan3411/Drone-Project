import type { AlertItem, Detection, MissionState, Telemetry } from "@/lib/mission-types";

export interface DemoTick {
  telemetry: Telemetry;
  detections: Detection[];
  /** Index of the waypoint the scout is flying to. */
  leg: number;
}

export interface MissionDataProvider {
  readonly mode: "demo" | "live";
  nextTick(input: DemoTick, missionState: MissionState): DemoTick;
  createAlert(): Omit<AlertItem, "id" | "time" | "mission">;
}
