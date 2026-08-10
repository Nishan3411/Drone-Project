import type { RescueObjectClass } from "@/shared/rescue-classes";
export type { RescueObjectClass } from "@/shared/rescue-classes";
export type RescueSource = "webcam" | "image" | "video";
export type ActivityState = "movement_detected" | "stationary" | "no_track_available";
export type VerificationStatus =
  "awaiting_verification" | "confirmed_person" | "needs_inspection" | "false_detection";

export interface PixelBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RescueDetection {
  detectionId: string;
  trackId: string;
  objectType: RescueObjectClass;
  classId: number;
  className: RescueObjectClass;
  confidence: number;
  needsReview: boolean;
  bbox: PixelBox;
  timestamp: string;
  frameId: string;
  source: RescueSource;
  activity: ActivityState;
  status: VerificationStatus;
  firstSeen: string;
  lastSeen: string;
  frameCount: number;
  modelName: string;
  modelVersion: string;
}

export interface RawModelDetection {
  objectType: RescueObjectClass;
  classId: number;
  className: RescueObjectClass;
  confidence: number;
  needsReview: boolean;
  bbox: PixelBox;
}
