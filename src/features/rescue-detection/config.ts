const publicEnv =
  (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env ?? {};

const numberEnv = (name: string, fallback: number) => {
  const value = Number(publicEnv[name]);
  return Number.isFinite(value) ? value : fallback;
};

export const rescueDetectionConfig = {
  modelId: publicEnv["VITE_AI_MODEL_ID"] || "onnx-community/yolov10n",
  confidenceThreshold: numberEnv("VITE_AI_CONFIDENCE_THRESHOLD", 0.5),
  reviewConfidenceThreshold: numberEnv("VITE_AI_REVIEW_CONFIDENCE_THRESHOLD", 0.25),
  frameSkip: Math.max(1, numberEnv("VITE_AI_FRAME_SKIP", 8)),
  videoSampleFps: Math.min(10, Math.max(0.5, numberEnv("VITE_AI_VIDEO_SAMPLE_FPS", 3))),
  nmsIouThreshold: Math.min(0.9, Math.max(0.1, numberEnv("VITE_AI_NMS_IOU_THRESHOLD", 0.5))),
  trackerIouThreshold: Math.min(
    0.9,
    Math.max(0.05, numberEnv("VITE_AI_TRACKER_IOU_THRESHOLD", 0.25)),
  ),
  classScoreDecay: Math.min(0.99, Math.max(0.1, numberEnv("VITE_AI_CLASS_SCORE_DECAY", 0.8))),
  maxDetections: Math.max(1, numberEnv("VITE_AI_MAX_DETECTIONS", 20)),
  stationaryMs: Math.max(2_000, numberEnv("VITE_AI_STATIONARY_MS", 8_000)),
  movementPixels: Math.max(2, numberEnv("VITE_AI_MOVEMENT_PIXELS", 12)),
  maxFileBytes: 100 * 1024 * 1024,
  maxVideoDurationSec: 300,
  maxImagePixels: 25_000_000,
  debug: publicEnv["VITE_AI_DEBUG"] === "true",
} as const;

export const acceptedImageTypes = new Set(["image/jpeg", "image/png"]);
export const acceptedVideoTypes = new Set([
  "video/mp4",
  "video/webm",
  "video/ogg",
  "video/quicktime",
]);
