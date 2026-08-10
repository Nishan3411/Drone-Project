export const ALERT_STATUSES = [
  "CREATED",
  "ACKNOWLEDGED",
  "ASSIGNED",
  "IN_PROGRESS",
  "RESOLVED",
  "ESCALATED",
  "CANCELLED",
] as const;

export type AlertStatus = (typeof ALERT_STATUSES)[number];

const transitions: Record<AlertStatus, readonly AlertStatus[]> = {
  CREATED: ["ACKNOWLEDGED", "ESCALATED", "CANCELLED"],
  ACKNOWLEDGED: ["ASSIGNED", "ESCALATED", "CANCELLED"],
  ASSIGNED: ["IN_PROGRESS", "ESCALATED", "CANCELLED"],
  IN_PROGRESS: ["RESOLVED", "ESCALATED", "CANCELLED"],
  ESCALATED: ["ACKNOWLEDGED", "ASSIGNED", "CANCELLED"],
  RESOLVED: [],
  CANCELLED: [],
};

export function assertAlertTransition(current: AlertStatus, requested: AlertStatus) {
  if (!transitions[current]?.includes(requested)) {
    throw Object.assign(new Error("Invalid alert state transition."), {
      status: 409,
      code: "INVALID_ALERT_TRANSITION",
    });
  }
}

export function normalizeLegacyAlertStatus(status: string): AlertStatus {
  if (status === "ACTIVE") return "CREATED";
  if ((ALERT_STATUSES as readonly string[]).includes(status)) return status as AlertStatus;
  throw Object.assign(new Error("Alert has an unsupported state."), {
    status: 409,
    code: "INVALID_ALERT_STATE",
  });
}
