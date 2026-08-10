import { apiRequest } from "./api-client";
import type { RescueDetection, VerificationStatus } from "@/features/rescue-detection/types";
import type { RescueLocation } from "@/lib/mission-types";

export const rescueDetectionService = {
  ingest(missionId: string, detection: RescueDetection, location: RescueLocation) {
    return apiRequest<{ data: RescueDetection }>("/rescue-detections", {
      method: "POST",
      body: JSON.stringify({ missionId, detection, location }),
    });
  },
  verify(
    detectionId: string,
    decision: Exclude<VerificationStatus, "awaiting_verification">,
    location?: RescueLocation,
    reason?: string,
  ) {
    return apiRequest<{ data: { alert?: unknown; detection: unknown } }>(
      `/rescue-detections/${encodeURIComponent(detectionId)}/verify`,
      { method: "POST", body: JSON.stringify({ decision, location, reason }) },
    );
  },
};
