import type { MissionDataProvider } from "@/providers/contracts/mission-data-provider";
import { mockAlertProvider } from "./mock-alert-provider";
import { mockDetectionProvider } from "./mock-detection-provider";
import { mockMissionResources } from "./mock-mission-resources";
import { stepScout } from "./scout-flight";

export const mockMissionDataProvider: MissionDataProvider = {
  mode: "demo",
  nextTick(input, missionState) {
    if (missionState === "IDLE") return input;
    const searching = missionState === "ACTIVE" || missionState === "MANUAL";
    return {
      ...stepScout(input, mockMissionResources.waypoints, missionState),
      detections: searching ? mockDetectionProvider.next(input.detections) : input.detections,
    };
  },
  createAlert() {
    return mockAlertProvider.create();
  },
};
