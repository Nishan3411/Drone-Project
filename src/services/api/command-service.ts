import { uniqueId } from "@/lib/unique-id";
import { apiRequest } from "./api-client";

export type CommandType =
  "START" | "PAUSE" | "RTH" | "MANUAL_OVERRIDE" | "ABORT" | "EMERGENCY_STOP" | "PAYLOAD_RELEASE";

export const commandService = {
  submit(missionId: string, type: CommandType, authorizationId?: string) {
    const idempotencyKey = `${missionId}:${type}:${uniqueId()}`;
    return apiRequest<{ data: { id: string; status: string } }>(`/missions/${missionId}/commands`, {
      method: "POST",
      body: JSON.stringify({ type, idempotencyKey, authorizationId }),
    }).then((r) => r.data);
  },
};
