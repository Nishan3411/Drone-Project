import type { AlertItem } from "@/lib/mission-types";
import { apiRequest } from "./api-client";

export const alertService = {
  list: (missionId: string) =>
    apiRequest<{ data: Array<Record<string, unknown>> }>(`/missions/${missionId}/alerts`).then(
      (r) => r.data.map(normalizeAlert),
    ),
  get: (id: string) =>
    apiRequest<{ data: Record<string, unknown> }>(`/alerts/${id}`).then((r) =>
      normalizeAlert(r.data),
    ),
  acknowledge: (id: string) => transition(id, "acknowledge"),
  assign: (id: string, operatorId: string) => transition(id, "assign", { operatorId }),
  start: (id: string) => transition(id, "start"),
  resolve: (id: string, resolutionNote: string) => transition(id, "resolve", { resolutionNote }),
  escalate: (id: string, reason: string) => transition(id, "escalate", { reason }),
  cancel: (id: string, reason: string) => transition(id, "cancel", { reason }),
};

function normalizeAlert(raw: Record<string, unknown>): AlertItem {
  const createdAt = String(raw["createdAt"] ?? new Date().toISOString());
  const latitude = Number(raw["latitude"]);
  const longitude = Number(raw["longitude"]);
  return {
    ...(raw as unknown as AlertItem),
    id: String(raw["id"]),
    rescueTargetId: String(raw["targetId"] ?? raw["detectionId"] ?? raw["rescueTargetId"] ?? ""),
    detectionId: String(raw["detectionId"] ?? ""),
    mission: String(raw["missionId"] ?? raw["mission"] ?? ""),
    time: createdAt.slice(11, 19),
    createdAt,
    updatedAt: raw["updatedAt"] ? String(raw["updatedAt"]) : createdAt,
    coords:
      Number.isFinite(latitude) && Number.isFinite(longitude)
        ? `${latitude.toFixed(7)} N, ${longitude.toFixed(7)} E`
        : "Location unavailable",
    status: (raw["status"] === "ACTIVE" ? "CREATED" : raw["status"]) as AlertItem["status"],
  };
}

function transition(id: string, action: string, body?: Record<string, unknown>) {
  return apiRequest<{ data: Record<string, unknown> }>(`/alerts/${id}/${action}`, {
    method: "POST",
    ...(body ? { body: JSON.stringify(body) } : {}),
  }).then((response) => normalizeAlert(response.data));
}
