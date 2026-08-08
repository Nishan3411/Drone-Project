import { acceptedImageTypes, acceptedVideoTypes, rescueDetectionConfig } from "./config";

export function validateMediaFile(file: Pick<File, "size" | "type">) {
  if (file.size > rescueDetectionConfig.maxFileBytes)
    return "File is larger than the 100 MB prototype limit.";
  if (!acceptedImageTypes.has(file.type) && !acceptedVideoTypes.has(file.type))
    return "Unsupported file. Use JPG, JPEG, PNG, MP4, WebM, OGG, or MOV.";
  return null;
}

export function cameraErrorMessage(error: unknown) {
  return error instanceof DOMException && error.name === "NotAllowedError"
    ? "Camera access denied. Allow camera permission or upload an image/video."
    : "Camera unavailable. Upload an image or video instead.";
}
