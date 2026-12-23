import type { NeedsAssessment } from "@/features/rescue-detection/needs-assessment";
export type Severity = "INFO" | "WARNING" | "HIGH" | "CRITICAL";
export type MissionState = "IDLE" | "ACTIVE" | "PAUSED" | "RTH" | "MANUAL" | "ABORTED";
export type TrackStatus = "TRACKING" | "MONITORING" | "LOST";
export type ObjectClass = "Human" | "Animal" | "Vehicle" | "Fire" | "Unknown";

export interface Telemetry {
  deviceId?: string;
  provider?: "demo" | "simulator" | "live";
  flightState?: string;
  gpsAccuracy?: number;
  sequence?: number;
  battery: number;
  altitude: number;
  speed: number;
  verticalSpeed: number;
  signal: number;
  satellites: number;
  distanceHome: number;
  flightTimeSec: number;
  cpuTemp: number;
  windSpeed: number;
  heading: number;
  /** Bank angle in degrees, right wing down positive. */
  roll?: number;
  /** Nose angle in degrees, nose up positive. */
  pitch?: number;
  lat: number;
  lng: number;
}

export interface Detection {
  id: string;
  label: ObjectClass;
  confidence: number;
  status: TrackStatus;
  priority: "HIGH" | "MEDIUM" | "LOW";
  firstSeen: string;
  lastSeen: string;
  trackedSec: number;
  lat: number;
  lng: number;
  /** normalized bbox in the camera frame: x, y, w, h (0..1) */
  box: { x: number; y: number; w: number; h: number };
  history: { t: string; confidence: number }[];
}

export interface AlertItem {
  id: string;
  time: string;
  severity: Severity;
  title: string;
  message: string;
  category: "Detection" | "System" | "Payload" | "Navigation";
  mission: string;
  coords: string;
  status:
    | "CREATED"
    | "ACKNOWLEDGED"
    | "ASSIGNED"
    | "IN_PROGRESS"
    | "RESOLVED"
    | "ESCALATED"
    | "CANCELLED";
  rescueTargetId?: string;
  detectionId?: string;
  confidence?: number | null;
  activity?: string | null;
  createdAt?: string;
  updatedAt?: string;
  acknowledgedAt?: string | null;
  acknowledgedBy?: string | null;
  assignedAt?: string | null;
  assignedTo?: string | null;
  assignedToName?: string | null;
  startedAt?: string | null;
  startedBy?: string | null;
  resolvedAt?: string | null;
  resolvedBy?: string | null;
  resolutionNote?: string | null;
  escalatedAt?: string | null;
  escalationReason?: string | null;
  cancelledAt?: string | null;
  cancellationReason?: string | null;
}

export type RescuePayloadKind = "food" | "medicine" | "rescue_kit";
export type RescueMissionStatus =
  "VERIFIED" | "PENDING" | "AUTHORIZED" | "DISPATCHED" | "DELIVERED" | "FAILED" | "CANCELLED";
export type RescueLocationSource = "device_gps" | "operator_selected" | "simulated";

export interface RescueLocation {
  lat: number;
  lng: number;
  accuracyMeters: number | null;
  timestamp: string;
  source: RescueLocationSource;
  operatorConfirmed: boolean;
}

export interface VerifiedRescueTarget {
  id: string;
  detectionId: string;
  trackId: string;
  confidence: number;
  activity: string;
  lat: number;
  lng: number;
  accuracyMeters: number | null;
  locationTimestamp: string;
  locationSource: RescueLocationSource;
  operatorConfirmed: boolean;
  simulatedLocation: boolean;
  status: RescueMissionStatus;
  payloadKind?: RescuePayloadKind;
  payloadId?: string;
  supplyMissionId?: string;
  commandId?: string;
  payloadName?: string;
  quantity?: number;
  unitWeightKg?: number;
  totalWeightKg?: number;
  capacityKg?: number;
  authorizedAt?: string;
  authorizationExpiresAt?: string;
  dispatchedAt?: string;
  deliveredAt?: string;
  failureReason?: string;
  /**
   * Small JPEG data URL cropped from the drone frame when the operator confirmed this person, so
   * responders can see who they are looking for. Not used for identification.
   */
  photo?: string;
  /** AI-suggested situation and supplies, worked out from the detection frame. */
  assessment?: NeedsAssessment;
}

export interface Waypoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
  altitude: number;
  status: "COMPLETE" | "CURRENT" | "PENDING";
  kind: "HOME" | "WAYPOINT" | "TARGET" | "DROP" | "RETURN";
}

export interface Payload {
  id: string;
  name: string;
  type: string;
  weightKg: number;
  status: "READY" | "ARMED" | "RELEASED" | "SAFE";
  mechanism: "LOCKED" | "UNLOCKED";
  target: string;
  lat: number;
  lng: number;
}

export interface MissionRecord {
  id: string;
  date: string;
  type: string;
  duration: string;
  distanceKm: number;
  detections: number;
  alerts: number;
  payloads: number;
  status: "Completed" | "Aborted" | "Partial" | "In Progress";
  timeline: { t: string; label: string; detail: string }[];
  path: [number, number][];
}
