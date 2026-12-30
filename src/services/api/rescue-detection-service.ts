import type { NeedsAssessment } from "@/features/rescue-detection/needs-assessment";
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
    /** Snapshot of the confirmed person and the AI's needs assessment, shown to responders. */
    extras?: { snapshot?: string | undefined; assessment?: NeedsAssessment | undefined },
  ) {
    return apiRequest<{ data: { alert?: unknown; detection: { rescueId?: string } } }>(
      `/rescue-detections/${encodeURIComponent(detectionId)}/verify`,
      {
        method: "POST",
        body: JSON.stringify({
          decision,
          location,
          reason,
          ...(extras?.snapshot ? { snapshot: extras.snapshot } : {}),
          ...(extras?.assessment ? { assessment: extras.assessment } : {}),
        }),
      },
    );
  },
  /** A field responder reports reaching the confirmed person. */
  reportOnScene(detectionId: string, targetLabel: string, responderName?: string) {
    return apiRequest<{ data: unknown }>(
      `/rescue-detections/${encodeURIComponent(detectionId)}/on-scene`,
      { method: "POST", body: JSON.stringify({ targetLabel, responderName }) },
    );
  },
};
