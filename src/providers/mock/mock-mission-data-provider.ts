import type { MissionDataProvider } from "@/providers/contracts/mission-data-provider";
import { mockAlertProvider } from "./mock-alert-provider";
import { mockDetectionProvider } from "./mock-detection-provider";
import { mockMissionResources } from "./mock-mission-resources";
import { AREA_SEARCH_TIME_SCALE, stepAreaSearch } from "./area-search-flight";
import { stepScout } from "./scout-flight";

export const mockMissionDataProvider: MissionDataProvider = {
  mode: "demo",
  nextTick(input, missionState) {
    if (missionState === "IDLE") return input;
    const searching = missionState === "ACTIVE" || missionState === "MANUAL";
    const detections = searching ? mockDetectionProvider.next(input.detections) : input.detections;
    if (input.search) {
      let now = { telemetry: input.telemetry, search: input.search };
      for (let second = 0; second < AREA_SEARCH_TIME_SCALE; second++)
        now = stepAreaSearch(now.telemetry, now.search, missionState);
      return { ...input, ...now, detections };
    }
    return {
      ...input,
      ...stepScout(input, mockMissionResources.waypoints, missionState),
      detections,
    };
  },
  createAlert() {
    return mockAlertProvider.create();
  },
};
