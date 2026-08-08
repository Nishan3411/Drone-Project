import { apiRequest } from "./api-client";

export interface PayloadAuthorizationEvidence {
  missionId: string;
  payloadId: string;
  targetId: string;
  confidence: number;
  tracking: true;
  locationVerified: true;
  geofenceClear: true;
  groundClear: true;
  weatherSafe: true;
}

export const payloadService = {
  requestAuthorization: (evidence: PayloadAuthorizationEvidence) =>
    apiRequest<{ data: { id: string; decision: string; expiresAt: string } }>(
      "/payload-authorizations",
      { method: "POST", body: JSON.stringify(evidence) },
    ).then((r) => r.data),
  approve: (id: string) =>
    apiRequest<{ data: { id: string; decision: string } }>(
      `/payload-authorizations/${id}/approve`,
      { method: "POST" },
    ).then((r) => r.data),
};
