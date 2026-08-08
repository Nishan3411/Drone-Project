import type { AlertItem } from "@/lib/mission-types";
import { apiRequest } from "./api-client";

export const alertService = {
  list: (missionId: string) =>
    apiRequest<{ data: AlertItem[] }>(`/missions/${missionId}/alerts`).then((r) => r.data),
  acknowledge: (id: string) =>
    apiRequest<{ data: AlertItem }>(`/alerts/${id}/acknowledge`, { method: "PATCH" }).then(
      (r) => r.data,
    ),
};
