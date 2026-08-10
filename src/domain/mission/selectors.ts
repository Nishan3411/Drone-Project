import type { AlertItem, Detection, MissionRecord, Payload, Waypoint } from "@/lib/mission-types";

export const selectCurrentWaypoint = (waypoints: readonly Waypoint[]) =>
  waypoints.find((waypoint) => waypoint.status === "CURRENT");

export const selectActiveAlertCount = (alerts: readonly AlertItem[]) =>
  alerts.filter((alert) => !["RESOLVED", "CANCELLED"].includes(alert.status)).length;

export const selectSelectedTarget = (detections: readonly Detection[], selectedTargetId: string) =>
  detections.find((detection) => detection.id === selectedTargetId);

export const selectPrimaryPayload = (payloads: readonly Payload[]) => payloads[0];

export const selectMissionRecord = (records: readonly MissionRecord[], id: string) =>
  records.find((record) => record.id === id);
