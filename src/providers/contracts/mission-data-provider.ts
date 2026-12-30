import type { AreaSearch } from "@/providers/mock/area-search-flight";
import type { AlertItem, Detection, MissionState, Telemetry } from "@/lib/mission-types";

export interface DemoTick {
  telemetry: Telemetry;
  detections: Detection[];
  /** Index of the waypoint the scout is flying to. */
  leg: number;
  /** Set while the scout searches the whole area instead of flying its usual route. */
  search: AreaSearch | null;
}

export interface MissionDataProvider {
  readonly mode: "demo" | "live";
  nextTick(input: DemoTick, missionState: MissionState): DemoTick;
  createAlert(): Omit<AlertItem, "id" | "time" | "mission">;
}
