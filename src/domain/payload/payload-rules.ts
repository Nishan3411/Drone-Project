import type { Detection, Payload } from "@/lib/mission-types";

export interface PayloadSafetyEvidence {
  locationVerified: boolean;
  safetyValidated: boolean;
  operatorAuthorized: boolean;
}

export interface PayloadEligibility {
  eligibleForAuthorization: boolean;
  eligibleForRelease: boolean;
  reasons: string[];
}

export function evaluatePayloadEligibility(
  target: Detection | undefined,
  payload: Payload | undefined,
  evidence: PayloadSafetyEvidence,
): PayloadEligibility {
  const reasons: string[] = [];
  if (!target) reasons.push("No target selected");
  if (target && target.confidence < 90) reasons.push("AI confidence is below 90%");
  if (target && target.status !== "TRACKING") reasons.push("Target is not continuously tracked");
  if (!payload) reasons.push("No payload assigned");
  if (target && payload && payload.target !== target.id)
    reasons.push("Payload is not assigned to the selected target");
  if (payload?.status === "RELEASED") reasons.push("Payload has already been released");
  if (!evidence.locationVerified) reasons.push("Location verification is incomplete");
  if (!evidence.safetyValidated) reasons.push("Safety validation is incomplete");

  const eligibleForAuthorization = reasons.length === 0;
  const releaseReasons = evidence.operatorAuthorized
    ? reasons
    : [...reasons, "Operator authorization is required"];
  return {
    eligibleForAuthorization,
    eligibleForRelease: releaseReasons.length === 0,
    reasons: releaseReasons,
  };
}
