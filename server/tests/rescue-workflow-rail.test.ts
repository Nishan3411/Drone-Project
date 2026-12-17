import { describe, expect, it } from "vitest";
import { deriveRescueWorkflow } from "../../src/domain/mission/rescue-workflow";
import type { AlertItem, VerifiedRescueTarget } from "../../src/lib/mission-types";

const target = (status: VerifiedRescueTarget["status"]): VerifiedRescueTarget => ({
  id: "RESCUE-01",
  detectionId: "DET-1",
  trackId: "person #01",
  confidence: 94,
  activity: "stationary",
  lat: 22.3,
  lng: 73.1,
  accuracyMeters: null,
  locationTimestamp: "2026-12-17T00:00:00.000Z",
  locationSource: "simulated",
  operatorConfirmed: false,
  simulatedLocation: true,
  status,
});
const alert = (status: AlertItem["status"]): AlertItem => ({
  id: "ALR-1",
  time: "00:00:00",
  severity: "CRITICAL",
  title: "RESCUE ALERT - OPERATOR VERIFIED",
  message: "",
  category: "Detection",
  mission: "AG-2026-042",
  coords: "",
  status,
  detectionId: "DET-1",
});
const current = (w: ReturnType<typeof deriveRescueWorkflow>) => w.next?.key;

describe("rescue workflow rail", () => {
  it("starts at detection when there is no verified target", () => {
    const w = deriveRescueWorkflow([], []);
    expect(current(w)).toBe("detect");
    expect(w.steps.filter((s) => s.state === "current")).toHaveLength(1);
  });

  it("walks every stage of the rescue in order", () => {
    expect(current(deriveRescueWorkflow([target("VERIFIED")], [alert("CREATED")]))).toBe("alert");
    expect(current(deriveRescueWorkflow([target("VERIFIED")], [alert("IN_PROGRESS")]))).toBe(
      "supply",
    );
    expect(current(deriveRescueWorkflow([target("PENDING")], [alert("IN_PROGRESS")]))).toBe(
      "authorize",
    );
    expect(current(deriveRescueWorkflow([target("AUTHORIZED")], []))).toBe("dispatch");
    expect(current(deriveRescueWorkflow([target("DISPATCHED")], []))).toBe("deliver");
    expect(current(deriveRescueWorkflow([target("DELIVERED")], []))).toBe("review");
    expect(deriveRescueWorkflow([target("DELIVERED")], [], true).next).toBeUndefined();
  });

  it("links the alert to its target and prefers the unfinished rescue", () => {
    const done = { ...target("DELIVERED"), id: "RESCUE-02", detectionId: "DET-2" };
    const w = deriveRescueWorkflow([done, target("PENDING")], [alert("IN_PROGRESS")]);
    expect(w.target?.id).toBe("RESCUE-01");
    expect(w.alert?.id).toBe("ALR-1");
  });
});
