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

/** AI confidence (percent) at or above which a delivery can be authorized without a written reason. */
export const AUTHORIZE_CONFIDENCE_PERCENT = 90;
/** Minimum length of a written justification for a low-confidence decision. */
export const MIN_JUSTIFICATION_LENGTH = 15;

export function hasJustification(text: string | undefined) {
  return (text?.trim().length ?? 0) >= MIN_JUSTIFICATION_LENGTH;
}

/**
 * Below 90% AI confidence a commander may still authorize a delivery (people in murky flood
 * footage often score low), but only with a written reason that goes into the audit log.
 */
export function assertAuthorizationJustified(confidencePercent: number, justification?: string) {
  if (confidencePercent >= AUTHORIZE_CONFIDENCE_PERCENT || hasJustification(justification)) return;
  throw new SupplyWorkflowError(
    "LOW_CONFIDENCE_JUSTIFICATION_REQUIRED",
    `AI confidence is ${confidencePercent.toFixed(1)}%, below ${AUTHORIZE_CONFIDENCE_PERCENT}%. Record why this delivery is justified (at least ${MIN_JUSTIFICATION_LENGTH} characters).`,
  );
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

const isExpired = (expiresAt: string | Date, now: Date) =>
  new Date(expiresAt).getTime() <= now.getTime();

/** Pass the approval's expiry time so that a commander can approve again once it has run out. */
export function assertTransition(
  from: SupplyMissionState,
  to: SupplyMissionState,
  authorizationExpiresAt?: string | Date | null,
  now = new Date(),
) {
  if (
    from === "AUTHORIZED" &&
    to === "AUTHORIZED" &&
    authorizationExpiresAt &&
    isExpired(authorizationExpiresAt, now)
  )
    return;
  if (!transitions[from].includes(to))
    throw new SupplyWorkflowError(
      "INVALID_MISSION_TRANSITION",
      `Supply mission cannot transition from ${from} to ${to}`,
    );
}

export function assertAuthorizationValid(expiresAt: string | Date, now = new Date()) {
  if (isExpired(expiresAt, now))
    throw new SupplyWorkflowError(
      "AUTHORIZATION_EXPIRED",
      "Mission authorization has expired. Approve the delivery again.",
    );
}
