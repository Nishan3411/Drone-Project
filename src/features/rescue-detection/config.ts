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
  maxDetections: Math.max(1, numberEnv("VITE_AI_MAX_DETECTIONS", 20)),
  stationaryMs: Math.max(2_000, numberEnv("VITE_AI_STATIONARY_MS", 8_000)),
  movementPixels: Math.max(2, numberEnv("VITE_AI_MOVEMENT_PIXELS", 12)),
  maxFileBytes: 100 * 1024 * 1024,
  debug: publicEnv["VITE_AI_DEBUG"] === "true",
} as const;

export const acceptedImageTypes = new Set(["image/jpeg", "image/png"]);
export const acceptedVideoTypes = new Set([
  "video/mp4",
  "video/webm",
  "video/ogg",
  "video/quicktime",
]);
