import { acceptedImageTypes, acceptedVideoTypes, rescueDetectionConfig } from "./config";

export function validateMediaFile(file: Pick<File, "size" | "type">) {
  if (file.size > rescueDetectionConfig.maxFileBytes)
    return "File is larger than the 100 MB prototype limit.";
  if (!acceptedImageTypes.has(file.type) && !acceptedVideoTypes.has(file.type))
    return "Unsupported file. Use JPG, JPEG, PNG, MP4, WebM, OGG, or MOV.";
  return null;
}

export function cameraErrorMessage(error: unknown) {
  if (!(error instanceof DOMException))
    return "Camera unavailable. Upload an image or video instead.";
  if (error.name === "NotAllowedError")
    return "Camera access denied. Please allow camera access in browser settings.";
  if (error.name === "NotFoundError") return "No camera device was found.";
  if (error.name === "NotReadableError")
    return "Camera is unavailable or already in use by another application.";
  return "Camera unavailable. Upload an image or video instead.";
}
