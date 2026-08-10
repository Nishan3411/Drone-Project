import { describe, expect, it } from "vitest";
import { COCO_RESCUE_CLASS_IDS } from "../../src/shared/rescue-classes";
import {
  nonMaximumSuppression,
  parseYoloPredictions,
  validateModelClassTable,
} from "../../src/features/rescue-detection/yolo-detector";
import { CentroidTracker } from "../../src/features/rescue-detection/tracker";
import type { RawModelDetection } from "../../src/features/rescue-detection/types";

const labels = Object.fromEntries(
  Array.from({ length: 80 }, (_, id) => [String(id), `class-${id}`]),
);
for (const [name, id] of Object.entries(COCO_RESCUE_CLASS_IDS)) labels[String(id)] = name;
const raw = (
  objectType: RawModelDetection["objectType"],
  confidence = 0.9,
  x = 10,
): RawModelDetection => ({
  objectType,
  className: objectType,
  classId: COCO_RESCUE_CLASS_IDS[objectType],
  confidence,
  needsReview: confidence < 0.5,
  bbox: { x, y: 10, width: 100, height: 100 },
});

describe("authoritative AI class mapping", () => {
  it("verifies COCO person, dog and horse IDs", () => {
    expect(validateModelClassTable(labels)).toEqual({ classCount: 80 });
    const parsed = parseYoloPredictions(
      [
        [0, 0, 20, 20, 0.96, 0],
        [20, 0, 40, 20, 0.88, 16],
        [40, 0, 60, 20, 0.91, 17],
      ],
      labels,
    );
    expect(parsed.map((x) => x.className)).toEqual(["person", "horse", "dog"]);
  });
  it("fails closed when model metadata disagrees", () => {
    expect(() => validateModelClassTable({ ...labels, "17": "dog" })).toThrow(
      /class 17 must be horse/,
    );
  });
});
describe("NMS and temporal tracking", () => {
  it("suppresses same-class overlap without removing nearby people", () => {
    const kept = nonMaximumSuppression(
      [raw("person", 0.95, 10), raw("person", 0.8, 12), raw("person", 0.9, 150)],
      0.5,
    );
    expect(kept).toHaveLength(2);
  });
  it("keeps one weak wrong frame from replacing a stable horse track", () => {
    const tracker = new CentroidTracker();
    let result = tracker.update([raw("horse", 0.92)], "video", "f1", 1000);
    result = tracker.update([raw("horse", 0.94)], "video", "f2", 1100);
    result = tracker.update([raw("dog", 0.31)], "video", "f3", 1200);
    expect(result[0]?.objectType).toBe("horse");
    expect(result[0]?.trackId).toBe("Horse #01");
  });
  it("resets classification state when a new media source starts", () => {
    const tracker = new CentroidTracker();
    tracker.update([raw("dog", 0.95)], "image", "image-1", 1000);
    const horse = tracker.update([raw("horse", 0.9)], "video", "video-1", 1100);
    expect(horse[0]?.objectType).toBe("horse");
    expect(horse[0]?.trackId).toBe("Horse #01");
  });
  it("marks stationary tracks without claiming life state", () => {
    const tracker = new CentroidTracker();
    tracker.update([raw("person")], "video", "f1", 1000);
    const result = tracker.update([raw("person")], "video", "f2", 10000);
    expect(result[0]?.activity).toBe("stationary");
    expect(JSON.stringify(result[0])).not.toMatch(/alive|dead/i);
  });
});
