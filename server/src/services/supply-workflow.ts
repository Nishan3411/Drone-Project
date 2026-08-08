export const SUPPLY_MISSION_STATES = [
  "PENDING",
  "AUTHORIZED",
  "DISPATCHED",
  "DELIVERED",
  "FAILED",
  "CANCELLED",
] as const;

export type SupplyMissionState = (typeof SUPPLY_MISSION_STATES)[number];
export type SupplyPayloadKind = "food" | "medicine" | "rescue_kit";

export const payloadCatalog: Record<
  SupplyPayloadKind,
  { id: string; name: string; unitWeightKg: number }
> = {
  food: { id: "PL-02", name: "Emergency Food / Water Pack", unitWeightKg: 2 },
  medicine: { id: "PL-01", name: "Emergency Medical Kit", unitWeightKg: 1.5 },
  rescue_kit: { id: "PL-03", name: "Emergency Rescue Kit", unitWeightKg: 3 },
};

const transitions: Record<SupplyMissionState, readonly SupplyMissionState[]> = {
  PENDING: ["AUTHORIZED", "FAILED", "CANCELLED"],
  AUTHORIZED: ["DISPATCHED", "FAILED", "CANCELLED"],
  DISPATCHED: ["DELIVERED", "FAILED"],
  DELIVERED: [],
  FAILED: [],
  CANCELLED: [],
};

export class SupplyWorkflowError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 409,
  ) {
    super(message);
    this.name = "SupplyWorkflowError";
  }
}

export function calculatePayloadWeight(
  payloadKind: SupplyPayloadKind,
  quantity: number,
  capacityKg: number,
) {
  if (!Number.isInteger(quantity) || quantity <= 0)
    throw new SupplyWorkflowError(
      "INVALID_QUANTITY",
      "Quantity must be a positive whole number",
      400,
    );
  if (quantity > 100)
    throw new SupplyWorkflowError("INVALID_QUANTITY", "Quantity exceeds the permitted limit", 400);
  const item = payloadCatalog[payloadKind];
  const totalWeightKg = Number((quantity * item.unitWeightKg).toFixed(3));
  if (totalWeightKg > capacityKg)
    throw new SupplyWorkflowError(
      "PAYLOAD_CAPACITY_EXCEEDED",
      `Payload exceeds drone capacity (${totalWeightKg} kg > ${capacityKg} kg)`,
    );
  return { ...item, quantity, totalWeightKg, capacityKg };
}

export function assertTransition(from: SupplyMissionState, to: SupplyMissionState) {
  if (!transitions[from].includes(to))
    throw new SupplyWorkflowError(
      "INVALID_MISSION_TRANSITION",
      `Supply mission cannot transition from ${from} to ${to}`,
    );
}

export function assertAuthorizationValid(expiresAt: string | Date, now = new Date()) {
  if (new Date(expiresAt).getTime() <= now.getTime())
    throw new SupplyWorkflowError("AUTHORIZATION_EXPIRED", "Mission authorization has expired");
}
