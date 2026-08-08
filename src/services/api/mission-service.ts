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
};
