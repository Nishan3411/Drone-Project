import type { DataMode } from "@/config/runtime";
import type { MissionDataProvider } from "./contracts/mission-data-provider";
import { liveMissionDataProvider } from "./live/live-mission-data-provider";
import { mockMissionDataProvider } from "./mock/mock-mission-data-provider";

export function getMissionDataProvider(mode: DataMode): MissionDataProvider {
  return mode === "demo" ? mockMissionDataProvider : liveMissionDataProvider;
}
