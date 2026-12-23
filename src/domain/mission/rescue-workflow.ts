import type { AlertItem, VerifiedRescueTarget } from "@/lib/mission-types";

export type WorkflowStepState = "done" | "current" | "todo";

export interface WorkflowStep {
  key: "detect" | "alert" | "supply" | "authorize" | "dispatch" | "deliver" | "review";
  label: string;
  /** What the operator does on this step, shown as the "Next" call to action. */
  action: string;
  to: "/detection" | "/alerts" | "/dashboard" | "/history";
  state: WorkflowStepState;
}

export interface RescueWorkflow {
  target: VerifiedRescueTarget | undefined;
  alert: AlertItem | undefined;
  steps: WorkflowStep[];
  /** The first unfinished step, or undefined once the rescue is fully reviewed. */
  next: WorkflowStep | undefined;
}

const SUPPLY_ORDER = ["VERIFIED", "PENDING", "AUTHORIZED", "DISPATCHED", "DELIVERED"] as const;

/** True when an alert belongs to the given rescue target (linked by target id or detection id). */
export function alertMatchesTarget(alert: AlertItem, target: VerifiedRescueTarget) {
  return (
    alert.rescueTargetId === target.id ||
    (!!target.detectionId && alert.detectionId === target.detectionId)
  );
}

/**
 * The server-backed alert for a rescue target. Confirming a person also shows an instant local
 * copy (no detectionId) that the server cannot act on, so the persisted one always wins.
 */
export function findRescueAlert(alerts: readonly AlertItem[], target: VerifiedRescueTarget) {
  const linked = alerts.filter((a) => a.category === "Detection" && alertMatchesTarget(a, target));
  return linked.find((a) => !!a.detectionId) ?? linked[0];
}

/** True once the alert exists on the server (safe to acknowledge, assign, resolve...). */
export const isPersistedAlert = (alert: AlertItem) => !!alert.detectionId;

const isFinished = (target: VerifiedRescueTarget) =>
  ["DELIVERED", "FAILED", "CANCELLED"].includes(target.status);

/**
 * Most urgent first: AI-assessed priority (critical before high before low), then whoever has
 * been waiting longest. Targets without an assessment count as high priority.
 */
export function orderRescueTargets(targets: readonly VerifiedRescueTarget[]) {
  return [...targets].sort(
    (a, b) =>
      (a.assessment?.priority ?? 2) - (b.assessment?.priority ?? 2) ||
      Date.parse(a.locationTimestamp) - Date.parse(b.locationTimestamp),
  );
}

/** People confirmed but not yet helped, most urgent first. */
export function openRescueTargets(targets: readonly VerifiedRescueTarget[]) {
  return orderRescueTargets(targets).filter((target) => !isFinished(target));
}

/**
 * Picks the rescue the operator is working on (most urgent unfinished, else newest) and works out
 * which step of the end-to-end flow it has reached, so every page can show the same next action.
 */
export function deriveRescueWorkflow(
  targets: readonly VerifiedRescueTarget[],
  alerts: readonly AlertItem[],
  historyReviewed = false,
  /** A courier drone flies and drops the kit itself, so there is nothing to confirm by hand. */
  courierDelivers = false,
): RescueWorkflow {
  // When everyone has been helped, stay on the most recent delivery.
  const lastDelivered = [...targets]
    .filter((t) => t.deliveredAt)
    .sort((a, b) => Date.parse(b.deliveredAt!) - Date.parse(a.deliveredAt!))[0];
  const active =
    orderRescueTargets(targets).find((t) => !isFinished(t)) ?? lastDelivered ?? targets[0];
  const alert = active ? findRescueAlert(alerts, active) : undefined;

  const supplyRank = active
    ? SUPPLY_ORDER.indexOf(active.status as (typeof SUPPLY_ORDER)[number])
    : -1;
  const responded = !!alert && alert.status !== "CREATED";

  const done: Record<WorkflowStep["key"], boolean> = {
    detect: !!active,
    alert: !!active && (responded || supplyRank >= 1),
    supply: supplyRank >= 1,
    authorize: supplyRank >= 2,
    dispatch: supplyRank >= 3,
    deliver: supplyRank >= 4,
    review: supplyRank >= 4 && historyReviewed,
  };

  const blueprint: Omit<WorkflowStep, "state">[] = [
    {
      key: "detect",
      label: "Detect",
      action: "Detect and confirm a person",
      to: "/detection",
    },
    { key: "alert", label: "Respond", action: "Respond to the rescue alert", to: "/alerts" },
    { key: "supply", label: "Supply", action: "Create the supply mission", to: "/alerts" },
    { key: "authorize", label: "Authorize", action: "Authorize the delivery", to: "/alerts" },
    {
      key: "dispatch",
      label: "Dispatch",
      action: courierDelivers ? "Dispatch the courier drone" : "Dispatch the drone",
      to: "/alerts",
    },
    courierDelivers
      ? { key: "deliver", label: "Deliver", action: "Track the courier drone", to: "/dashboard" }
      : { key: "deliver", label: "Deliver", action: "Confirm the delivery", to: "/alerts" },
    { key: "review", label: "Review", action: "Review the mission record", to: "/history" },
  ];

  let currentAssigned = false;
  const steps = blueprint.map((step): WorkflowStep => {
    if (done[step.key]) return { ...step, state: "done" };
    if (!currentAssigned) {
      currentAssigned = true;
      return { ...step, state: "current" };
    }
    return { ...step, state: "todo" };
  });

  return { target: active, alert, steps, next: steps.find((s) => s.state === "current") };
}
