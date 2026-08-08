import { useQuery } from "@tanstack/react-query";
import { missionService } from "@/services/api/mission-service";

export function useMissionQuery(missionId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["mission", missionId],
    queryFn: () => missionService.get(missionId),
    enabled,
    retry: 2,
  });
}
