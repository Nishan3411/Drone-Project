import type { DetectionProvider } from "@/providers/contracts/detection-provider";
import { nextDemoRandom } from "./demo-random";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const mockDetectionProvider: DetectionProvider = {
  mode: "demo",
  next(current) {
    return current.map((detection) =>
      detection.status === "LOST"
        ? detection
        : {
            ...detection,
            confidence: Number(
              clamp(detection.confidence + (nextDemoRandom() - 0.48) * 0.8, 62, 99.2).toFixed(1),
            ),
            trackedSec: detection.trackedSec + 1,
            box: {
              ...detection.box,
              x: clamp(detection.box.x + (nextDemoRandom() - 0.5) * 0.006, 0.04, 0.78),
              y: clamp(detection.box.y + (nextDemoRandom() - 0.5) * 0.004, 0.08, 0.66),
            },
          },
    );
  },
};
