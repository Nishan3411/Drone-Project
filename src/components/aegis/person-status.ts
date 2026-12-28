import { useEffect, useState } from "react";
import {
  BriefcaseMedical,
  HeartPulse,
  House,
  LifeBuoy,
  PersonStanding,
  User,
  UtensilsCrossed,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { RescuePayloadKind, VerifiedRescueTarget } from "@/lib/mission-types";
import { openRescueTargets } from "@/domain/mission/rescue-workflow";
import type { RescueSituation } from "@/features/rescue-detection/needs-assessment";
import { courierStopFor, formatEta, type FleetState } from "@/services/api/fleet-service";

/** What a person needs, as an icon you can read at a glance. */
export const NEED_ICON: Record<RescueSituation, LucideIcon> = {
  in_water: LifeBuoy,
  lying_down: HeartPulse,
  stranded: House,
  on_dry_ground: PersonStanding,
};

export const NEED_SHORT: Record<RescueSituation, string> = {
  in_water: "In flood water",
  lying_down: "Possibly injured",
  stranded: "Stranded",
  on_dry_ground: "No water seen",
};

/** The kit the courier drops for a person, in plain words. */
export const KIT_LABEL: Record<RescuePayloadKind, string> = {
  rescue_kit: "Rescue kit",
  medicine: "First-aid kit",
  food: "Food and water",
};

export const KIT_ICON: Record<RescuePayloadKind, LucideIcon> = {
  rescue_kit: LifeBuoy,
  medicine: BriefcaseMedical,
  food: UtensilsCrossed,
};

export function needIcon(target: Pick<VerifiedRescueTarget, "assessment">): LucideIcon {
  return target.assessment ? NEED_ICON[target.assessment.situation] : User;
}

export function needLabel(target: Pick<VerifiedRescueTarget, "assessment">) {
  return target.assessment ? NEED_SHORT[target.assessment.situation] : "Confirmed person";
}

/**
 * Colour by meaning: red while the person still needs help, amber while the courier is on its
 * way, green once the kit has landed, grey if the rescue was stopped.
 */
export type PersonTone = "danger" | "courier" | "helped" | "stopped";

export function personTone(target: Pick<VerifiedRescueTarget, "status">): PersonTone {
  if (target.status === "DELIVERED") return "helped";
  if (target.status === "DISPATCHED") return "courier";
  if (target.status === "FAILED" || target.status === "CANCELLED") return "stopped";
  return "danger";
}

export const TONE_TEXT: Record<PersonTone, string> = {
  danger: "text-destructive",
  courier: "text-warning",
  helped: "text-success",
  stopped: "text-muted-foreground",
};

export const TONE_RING: Record<PersonTone, string> = {
  danger: "ring-destructive",
  courier: "ring-warning",
  helped: "ring-success",
  stopped: "ring-border",
};

export const TONE_BG: Record<PersonTone, string> = {
  danger: "bg-destructive",
  courier: "bg-warning",
  helped: "bg-success",
  stopped: "bg-muted-foreground",
};

export const TONE_FG: Record<PersonTone, string> = {
  danger: "text-destructive-foreground",
  courier: "text-warning-foreground",
  helped: "text-success-foreground",
  stopped: "text-background",
};

export const TONE_VAR: Record<PersonTone, string> = {
  danger: "var(--destructive)",
  courier: "var(--warning)",
  helped: "var(--success)",
  stopped: "var(--muted-foreground)",
};

/** Re-renders every `intervalMs`, for waiting timers. */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function formatElapsed(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m >= 60) return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
  return m ? `${m} min ${String(s).padStart(2, "0")} s` : `${s} s`;
}

/** How long the person waited (until the kit landed), or has been waiting so far. */
export function waitedMs(target: VerifiedRescueTarget, now: number) {
  const end = target.deliveredAt ? Date.parse(target.deliveredAt) : now;
  return end - Date.parse(target.locationTimestamp);
}

/** One plain sentence: where this person's rescue stands right now. */
export function personStatus(target: VerifiedRescueTarget, fleet: FleetState | null): string {
  switch (target.status) {
    case "VERIFIED":
      return "Confirmed, needs a supply plan";
    case "PENDING":
      return "Kit planned, waiting for approval";
    case "AUTHORIZED":
      return "Approved, ready to fly";
    case "DISPATCHED": {
      const stop = courierStopFor(fleet, target.supplyMissionId);
      if (!stop) return "Kit is on its way";
      if (stop.status === "LOADING") return "Courier loading the kit";
      if (stop.status === "DELIVERED") return "Kit dropped";
      if (stop.etaSeconds === 0) return "Courier overhead, dropping now";
      return `Courier arriving in ${formatEta(stop.etaSeconds ?? 0)}`;
    }
    case "DELIVERED":
      return "Helped: kit delivered";
    case "FAILED":
      return "Delivery failed";
    case "CANCELLED":
      return "Rescue cancelled";
  }
}

/** Everyone the scout found: who still needs help first, then who has been helped. */
export function peopleInOrder(targets: readonly VerifiedRescueTarget[]) {
  const open = openRescueTargets(targets);
  const helped = targets
    .filter((t) => t.status === "DELIVERED")
    .sort((a, b) => Date.parse(b.deliveredAt ?? "") - Date.parse(a.deliveredAt ?? ""));
  const stopped = targets.filter((t) => t.status === "FAILED" || t.status === "CANCELLED");
  return { open, helped, all: [...open, ...helped, ...stopped] };
}
