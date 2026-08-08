import type { MissionDataProvider } from "@/providers/contracts/mission-data-provider";

/** Phase 1 placeholder. Phase 5/6 will hydrate this provider from REST and Socket.IO. */
export const liveMissionDataProvider: MissionDataProvider = {
  mode: "live",
  nextTick(input) {
    return input;
  },
  createAlert() {
    throw new Error("Live alert source is not connected");
  },
};
