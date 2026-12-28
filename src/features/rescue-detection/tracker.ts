import { uniqueId } from "@/lib/unique-id";
import { rescueDetectionConfig } from "./config";
import { detectorModelInfo, boxIou } from "./yolo-detector";
import { isAnimalClass, RESCUE_OBJECT_CLASSES } from "@/shared/rescue-classes";
import type {
  ActivityState,
  PixelBox,
  RawModelDetection,
  RescueDetection,
  RescueSource,
} from "./types";

interface Track {
  id: string;
  detectionId: string;
  objectType: RawModelDetection["objectType"];
  classId: number;
  classScores: Map<RawModelDetection["objectType"], number>;
  latestByClass: Map<RawModelDetection["objectType"], RawModelDetection>;
  bbox: PixelBox;
  cx: number;
  cy: number;
  firstSeenAt: number;
  lastMovedAt: number;
  lastSeenAt: number;
  frameCount: number;
}
export class CentroidTracker {
  private tracks = new Map<string, Track>();
  private activeSource: RescueSource | undefined;
  private sequence = Object.fromEntries(RESCUE_OBJECT_CLASSES.map((name) => [name, 0])) as Record<
    RawModelDetection["objectType"],
    number
  >;
  update(items: RawModelDetection[], source: RescueSource, frameId: string, now = Date.now()) {
    if (this.activeSource !== source) {
      this.reset();
      this.activeSource = source;
    }
    const claimed = new Set<string>();
    const detections = items.map((item) => {
      const cx = item.bbox.x + item.bbox.width / 2,
        cy = item.bbox.y + item.bbox.height / 2;
      let match: Track | undefined,
        best = 0;
      for (const track of this.tracks.values()) {
        const sameCategory =
          track.objectType === item.objectType ||
          (isAnimalClass(track.objectType) && isAnimalClass(item.objectType));
        if (!sameCategory || claimed.has(track.id)) continue;
        const overlap = boxIou(track.bbox, item.bbox);
        const distance = Math.hypot(track.cx - cx, track.cy - cy);
        const candidateScore = overlap + Math.max(0, 1 - distance / 90) * 0.25;
        if (
          (overlap >= rescueDetectionConfig.trackerIouThreshold || distance < 90) &&
          candidateScore > best
        ) {
          best = candidateScore;
          match = track;
        }
      }
      if (!match) {
        this.sequence[item.objectType] += 1;
        const prefix = item.objectType[0]!.toUpperCase() + item.objectType.slice(1);
        match = {
          id: `${prefix} #${String(this.sequence[item.objectType]).padStart(2, "0")}`,
          detectionId: `DET-${uniqueId()}`,
          objectType: item.objectType,
          classId: item.classId,
          classScores: new Map([[item.objectType, item.confidence]]),
          latestByClass: new Map([[item.objectType, item]]),
          bbox: item.bbox,
          cx,
          cy,
          firstSeenAt: now,
          lastMovedAt: now,
          lastSeenAt: now,
          frameCount: 0,
        };
        this.tracks.set(match.id, match);
      } else {
        for (const [name, score] of match.classScores)
          match.classScores.set(name, score * rescueDetectionConfig.classScoreDecay);
        match.classScores.set(
          item.objectType,
          (match.classScores.get(item.objectType) ?? 0) + item.confidence,
        );
        match.latestByClass.set(item.objectType, item);
        const winner = [...match.classScores.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
        if (winner) {
          match.objectType = winner;
          match.classId = match.latestByClass.get(winner)?.classId ?? match.classId;
        }
      }
      const moved =
        Math.hypot(match.cx - cx, match.cy - cy) >= rescueDetectionConfig.movementPixels;
      if (moved) match.lastMovedAt = now;
      match.cx = cx;
      match.cy = cy;
      match.bbox = item.bbox;
      match.lastSeenAt = now;
      match.frameCount += 1;
      claimed.add(match.id);
      const activity: ActivityState = moved
        ? "movement_detected"
        : now - match.lastMovedAt >= rescueDetectionConfig.stationaryMs
          ? "stationary"
          : "no_track_available";
      const classified = match.latestByClass.get(match.objectType) ?? item;
      return {
        ...classified,
        bbox: item.bbox,
        objectType: match.objectType,
        className: match.objectType,
        classId: match.classId,
        detectionId: match.detectionId,
        trackId: match.id,
        timestamp: new Date(now).toISOString(),
        frameId,
        source,
        activity,
        status: "awaiting_verification",
        firstSeen: new Date(match.firstSeenAt).toISOString(),
        lastSeen: new Date(now).toISOString(),
        frameCount: match.frameCount,
        modelName: detectorModelInfo.architecture,
        modelVersion: detectorModelInfo.version,
      } satisfies RescueDetection;
    });
    for (const [id, track] of this.tracks)
      if (now - track.lastSeenAt > 5_000) this.tracks.delete(id);
    return detections;
  }
  reset() {
    this.tracks.clear();
    this.activeSource = undefined;
    this.sequence = Object.fromEntries(RESCUE_OBJECT_CLASSES.map((name) => [name, 0])) as Record<
      RawModelDetection["objectType"],
      number
    >;
  }
}
