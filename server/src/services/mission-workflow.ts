export const MISSION_STATUSES = [
  "DRAFT",
  "PENDING",
  "AUTHORIZED",
  "DISPATCHED",
  "IN_PROGRESS",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
] as const;
export type MissionWorkflowStatus = (typeof MISSION_STATUSES)[number];

const transitions: Record<MissionWorkflowStatus, readonly MissionWorkflowStatus[]> = {
  DRAFT: ["PENDING", "CANCELLED"],
  PENDING: ["AUTHORIZED", "CANCELLED"],
  AUTHORIZED: ["DISPATCHED", "CANCELLED"],
  DISPATCHED: ["IN_PROGRESS", "FAILED"],
  IN_PROGRESS: ["COMPLETED", "FAILED"],
  COMPLETED: [],
  FAILED: [],
  CANCELLED: [],
};

export function assertMissionTransition(from: MissionWorkflowStatus, to: MissionWorkflowStatus) {
  if (!transitions[from].includes(to))
    throw Object.assign(new Error(`Invalid mission state transition: ${from} -> ${to}`), {
      status: 409,
      code: "INVALID_MISSION_TRANSITION",
    });
}

export const missionIsEditable = (status: string) => status === "DRAFT" || status === "PENDING";
