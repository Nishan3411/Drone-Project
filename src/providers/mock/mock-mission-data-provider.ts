import type { MissionDataProvider } from "@/providers/contracts/mission-data-provider";
import { mockAlertProvider } from "./mock-alert-provider";
import { mockDetectionProvider } from "./mock-detection-provider";
import { mockTelemetryProvider } from "./mock-telemetry-provider";

export const mockMissionDataProvider: MissionDataProvider = {
  mode: "demo",
  nextTick(input, missionState) {
    const running = missionState === "ACTIVE" || missionState === "MANUAL";
    if (!running) return input;
    return {
      telemetry: mockTelemetryProvider.next(input.telemetry, missionState),
      detections: mockDetectionProvider.next(input.detections),
      progress: Math.min(input.progress + 0.0012, 1),
    };
  },
  createAlert() {
    return mockAlertProvider.create();
  },
};
