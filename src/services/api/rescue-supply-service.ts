import { apiRequest } from "./api-client";
import type { RescueLocation, RescuePayloadKind, VerifiedRescueTarget } from "@/lib/mission-types";

export interface RescueSupplyMissionInput {
  missionId: string;
  detectionId: string;
  targetId: string;
  payloadId: string;
  payloadKind: RescuePayloadKind;
  quantity: number;
  confidence: number;
  location: RescueLocation;
}

export const rescueSupplyService = {
  list(missionId: string) {
    return apiRequest<{ data: VerifiedRescueTarget[] }>(
      `/missions/${encodeURIComponent(missionId)}/rescue-targets`,
    ).then((response) => response.data);
  },
  create(input: RescueSupplyMissionInput) {
    return apiRequest<{ data: { id: string; status: string } }>("/rescue-supply-missions", {
      method: "POST",
      body: JSON.stringify(input),
    }).then((response) => response.data);
  },
  complete(id: string, commandId?: string) {
    return apiRequest<{ data: { id: string; status: string } }>(
      `/rescue-supply-missions/${encodeURIComponent(id)}/complete`,
      { method: "POST", body: JSON.stringify({ commandId }) },
    ).then((response) => response.data);
  },
  /** `justification` is required by the server when AI confidence is below 90%. */
  authorize(id: string, justification?: string) {
    return apiRequest<{ data: VerifiedRescueTarget }>(
      `/rescue-supply-missions/${encodeURIComponent(id)}/authorize`,
      { method: "POST", body: JSON.stringify(justification ? { justification } : {}) },
    ).then((response) => response.data);
  },
  dispatch(id: string) {
    return apiRequest<{ data: VerifiedRescueTarget }>(
      `/rescue-supply-missions/${encodeURIComponent(id)}/dispatch`,
      { method: "POST", body: "{}" },
    ).then((response) => response.data);
  },
};
