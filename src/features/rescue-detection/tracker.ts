import { rescueDetectionConfig } from "./config";
import { isAnimalClass, RESCUE_OBJECT_CLASSES } from "@/shared/rescue-classes";
import type { ActivityState, RawModelDetection, RescueDetection, RescueSource } from "./types";

interface Track {
  id: string;
  detectionId: string;
  objectType: RawModelDetection["objectType"];
  classId: number;
  classScores: Map<RawModelDetection["objectType"], number>;
  latestByClass: Map<RawModelDetection["objectType"], RawModelDetection>;
  cx: number;
  cy: number;
  lastMovedAt: number;
  lastSeenAt: number;
}

export class CentroidTracker {
  private tracks = new Map<string, Track>();
  private sequence = Object.fromEntries(RESCUE_OBJECT_CLASSES.map((name) => [name, 0])) as Record<
    RawModelDetection["objectType"],
    number
  >;

  update(items: RawModelDetection[], source: RescueSource, frameId: string, now = Date.now()) {
    const claimed = new Set<string>();
    const detections = items.map((item) => {
      const cx = item.bbox.x + item.bbox.width / 2;
      const cy = item.bbox.y + item.bbox.height / 2;
      let match: Track | undefined;
      let bestDistance = 90;
      for (const track of this.tracks.values()) {
        const sameCategory =
          track.objectType === item.objectType ||
          (isAnimalClass(track.objectType) && isAnimalClass(item.objectType));
        if (!sameCategory || claimed.has(track.id)) continue;
        const distance = Math.hypot(track.cx - cx, track.cy - cy);
        if (distance < bestDistance) {
          bestDistance = distance;
          match = track;
        }
      }
      if (!match) {
        this.sequence[item.objectType] += 1;
        const prefix = item.objectType[0]!.toUpperCase() + item.objectType.slice(1);
        match = {
          id: `${prefix} #${String(this.sequence[item.objectType]).padStart(2, "0")}`,
          detectionId: `DET-${item.objectType.toUpperCase()}-${String(
            this.sequence[item.objectType],
          ).padStart(2, "0")}`,
          objectType: item.objectType,
          classId: item.classId,
          classScores: new Map([[item.objectType, item.confidence]]),
          latestByClass: new Map([[item.objectType, item]]),
          cx,
          cy,
          lastMovedAt: now,
          lastSeenAt: now,
        };
        this.tracks.set(match.id, match);
      } else {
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
      match.lastSeenAt = now;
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
      } satisfies RescueDetection;
    });
    for (const [id, track] of this.tracks) {
      if (now - track.lastSeenAt > 5_000) this.tracks.delete(id);
    }
    return detections;
  }

  reset() {
    this.tracks.clear();
    this.sequence = Object.fromEntries(RESCUE_OBJECT_CLASSES.map((name) => [name, 0])) as Record<
      RawModelDetection["objectType"],
      number
    >;
  }
}
