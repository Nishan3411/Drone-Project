import type { MissionRecord, Waypoint } from "@/lib/mission-types";
import { apiRequest } from "./api-client";

interface Envelope<T> {
  data: T;
}
export interface ApiMission {
  id: string;
  droneId?: string;
  name: string;
  type: string;
  operationArea: string;
  status: string;
  progress: number;
  waypoints?: Waypoint[];
  alertId?: string;
  assignedTo?: string | null;
  routeValidationStatus?: string | null;
  createdAt?: string | null;
  authorizedAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
}
export interface WaypointInput {
  name: string;
  action: "NAVIGATE" | "HOVER" | "TARGET" | "RETURN_HOME";
  lat: number;
  lng: number;
  altitude: number;
}

export const missionService = {
  list: () => apiRequest<Envelope<ApiMission[]>>("/missions").then((r) => r.data),
  get: (id: string) => apiRequest<Envelope<ApiMission>>(`/missions/${id}`).then((r) => r.data),
  history: (id: string) =>
    apiRequest<Envelope<MissionRecord[]>>(`/missions/${id}/history`).then((r) => r.data),
  events: (id: string) =>
    apiRequest<Envelope<unknown[]>>(`/missions/${id}/events`).then((r) => r.data),
  analytics: (id: string) =>
    apiRequest<Envelope<Record<string, number>>>(`/missions/${id}/analytics`).then((r) => r.data),
  create: (input: {
    alertId: string;
    name: string;
    type: string;
    operationArea: string;
    priority: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  }) =>
    apiRequest<Envelope<ApiMission>>("/missions", {
      method: "POST",
      body: JSON.stringify(input),
    }).then((r) => r.data),
  addWaypoint: (id: string, input: WaypointInput) =>
    apiRequest<Envelope<Waypoint[]>>(`/missions/${id}/waypoints`, {
      method: "POST",
      body: JSON.stringify(input),
    }).then((r) => r.data),
  updateWaypoint: (id: string, waypointId: string, input: WaypointInput) =>
    apiRequest<Envelope<Waypoint[]>>(`/missions/${id}/waypoints/${waypointId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }).then((r) => r.data),
  deleteWaypoint: (id: string, waypointId: string) =>
    apiRequest<Envelope<Waypoint[]>>(`/missions/${id}/waypoints/${waypointId}`, {
      method: "DELETE",
    }).then((r) => r.data),
  validateRoute: (id: string) =>
    apiRequest<Envelope<{ valid: boolean; code: string; detail: string; distanceKm?: number }>>(
      `/missions/${id}/validate-route`,
      { method: "POST" },
    ).then((r) => r.data),
  assign: (id: string, operatorId: string) =>
    apiRequest<Envelope<ApiMission>>(`/missions/${id}/assign`, {
      method: "POST",
      body: JSON.stringify({ operatorId }),
    }).then((r) => r.data),
  submit: (id: string) =>
    apiRequest<Envelope<ApiMission>>(`/missions/${id}/submit`, { method: "POST" }).then(
      (r) => r.data,
    ),
  authorize: (id: string) =>
    apiRequest<Envelope<ApiMission>>(`/missions/${id}/authorize`, { method: "POST" }).then(
      (r) => r.data,
    ),
  dispatch: (id: string) =>
    apiRequest<Envelope<{ mission: ApiMission; command: unknown }>>(`/missions/${id}/dispatch`, {
      method: "POST",
    }).then((r) => r.data),
  commands: (id: string) =>
    apiRequest<Envelope<unknown[]>>(`/missions/${id}/drone-commands`).then((r) => r.data),
};
