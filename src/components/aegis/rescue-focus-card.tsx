import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  CheckCircle2,
  MapPin,
  Radar,
  ScanSearch,
  Smartphone,
  User,
} from "lucide-react";
import { useMission } from "@/lib/mission-store";
import { deriveRescueWorkflow, openRescueTargets } from "@/domain/mission/rescue-workflow";
import { PAYLOAD_LABEL, PRIORITY_LABEL } from "@/features/rescue-detection/needs-assessment";
import { distanceMeters } from "@/lib/geo";
import { cn } from "@/lib/utils";
import { PresentButton } from "./presenter";

const STATUS_TEXT: Record<string, string> = {
  VERIFIED: "Person confirmed — waiting for a supply mission",
  PENDING: "Supply mission planned — waiting for commander authorization",
  AUTHORIZED: "Delivery authorized — ready to dispatch",
  DISPATCHED: "Drone en route with supplies",
  DELIVERED: "Supplies delivered",
  FAILED: "Delivery failed",
  CANCELLED: "Rescue cancelled",
};

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

function elapsed(fromIso: string, now: number) {
  const seconds = Math.max(0, Math.floor((now - Date.parse(fromIso)) / 1000));
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m ? `${m} min ${String(s).padStart(2, "0")} s` : `${s} s`;
}

/**
 * The first thing on the dashboard: who needs help, where, for how long, and the one action
 * that moves the rescue forward. When nobody has been found it shows a calm scanning state.
 */
export function RescueFocusCard() {
  const { verifiedRescueTargets, alerts, telemetry } = useMission();
  const now = useNow();
  const workflow = useMemo(
    () => deriveRescueWorkflow(verifiedRescueTargets, alerts),
    [alerts, verifiedRescueTargets],
  );
  const target = workflow.target;

  if (!target)
    return (
      <section className="panel animate-enter flex flex-wrap items-center gap-4 px-5 py-4">
        <div className="relative grid size-12 place-items-center rounded-full border border-success/40 bg-success/10 text-success">
          <Radar className="size-6" />
          <span className="absolute inset-0 animate-ping rounded-full border border-success/30" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-success">Scanning sector</div>
          <div className="font-display text-xl font-bold">No person detected yet</div>
          <div className="text-[13px] text-muted-foreground">
            The drone is surveying the mission area. Run AI detection on the camera feed to look for
            people who need help.
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PresentButton className="px-4 py-2.5 text-sm" />
          <Link
            to="/detection"
            className="inline-flex items-center gap-2 rounded-md border border-primary/50 px-4 py-2.5 text-sm font-semibold text-primary hover:bg-primary/10"
          >
            <ScanSearch className="size-4" /> Run detection
          </Link>
        </div>
      </section>
    );

  const others = openRescueTargets(verifiedRescueTargets).filter((item) => item.id !== target.id);
  const delivered = target.status === "DELIVERED";
  const failed = target.status === "FAILED" || target.status === "CANCELLED";
  const doneSteps = workflow.steps.filter((s) => s.state === "done").length;
  const droneDistance = distanceMeters(telemetry, target);
  const etaMin =
    target.status === "DISPATCHED" && telemetry.speed > 0.5
      ? droneDistance / telemetry.speed / 60
      : undefined;

  return (
    <section
      aria-label="Active rescue"
      className={cn(
        "panel animate-enter relative overflow-hidden border-l-4 px-5 py-4",
        delivered ? "border-l-success" : failed ? "border-l-warning" : "border-l-destructive",
      )}
    >
      {!delivered && !failed && (
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_120%_at_0%_50%,color-mix(in_oklab,var(--destructive)_12%,transparent),transparent_70%)]" />
      )}
      <div className="relative flex flex-wrap items-center gap-5">
        <div
          className={cn(
            "relative grid size-16 shrink-0 place-items-center rounded-full border-2",
            delivered
              ? "border-success bg-success/10 text-success"
              : "border-destructive bg-destructive/10 text-destructive",
          )}
        >
          {delivered ? <CheckCircle2 className="size-8" /> : <User className="size-8" />}
          {!delivered && !failed && (
            <span className="absolute -inset-1 animate-ping rounded-full border border-destructive/50" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div
            className={cn(
              "text-[13px] font-bold",
              delivered ? "text-success" : failed ? "text-warning" : "text-destructive",
            )}
          >
            {delivered ? "Person reached" : failed ? "Rescue interrupted" : "Person needs help"}
          </div>
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h2 className="font-display text-2xl font-bold">{target.id}</h2>
            <span className="text-[14px] text-foreground">{STATUS_TEXT[target.status]}</span>
            {target.assessment && !delivered && (
              <span className="rounded-sm border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-[12px] font-semibold text-destructive">
                {target.assessment.label} · needs {PAYLOAD_LABEL[target.assessment.payloadKind]}
              </span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-muted-foreground">
            <span>
              AI confidence{" "}
              <strong className="num text-foreground">
                {(target.confidence * (target.confidence <= 1 ? 100 : 1)).toFixed(1)}%
              </strong>
            </span>
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" />
              <span className="num text-foreground">
                {target.lat.toFixed(5)}, {target.lng.toFixed(5)}
              </span>
              {target.simulatedLocation && <span>(simulated)</span>}
            </span>
            <span>
              {delivered && target.deliveredAt ? "Delivered after " : "Waiting "}
              <strong className="num text-foreground">
                {elapsed(
                  target.locationTimestamp,
                  delivered && target.deliveredAt ? Date.parse(target.deliveredAt) : now,
                )}
              </strong>
            </span>
            {etaMin !== undefined && (
              <span>
                Drone ETA <strong className="num text-foreground">{etaMin.toFixed(1)} min</strong>
              </span>
            )}
            {target.payloadName && (
              <span>
                Payload{" "}
                <strong className="text-foreground">
                  {target.quantity ? `${target.quantity}× ` : ""}
                  {target.payloadName}
                </strong>
              </span>
            )}
          </div>
          <div className="mt-3 flex max-w-md items-center gap-1" aria-label="Rescue progress">
            {workflow.steps.map((step) => (
              <span
                key={step.key}
                title={step.label}
                className={cn(
                  "h-1.5 flex-1 rounded-full transition-colors duration-500",
                  step.state === "done"
                    ? "bg-success"
                    : step.state === "current"
                      ? "bg-primary"
                      : "bg-elevated",
                )}
              />
            ))}
            <span className="num ml-2 text-[12px] text-muted-foreground">
              {doneSteps}/{workflow.steps.length}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-stretch gap-2">
          {workflow.next &&
            (workflow.next.to === "/alerts" ? (
              <Link
                to="/alerts"
                search={{ target: target.id }}
                className="inline-flex items-center justify-center gap-2 rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
              >
                {workflow.next.action} <ArrowRight className="size-4" />
              </Link>
            ) : (
              <Link
                to={workflow.next.to}
                className="inline-flex items-center justify-center gap-2 rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
              >
                {workflow.next.action} <ArrowRight className="size-4" />
              </Link>
            ))}
          <Link
            to="/responder"
            className="inline-flex items-center justify-center gap-2 rounded-md border border-border px-4 py-2 text-[13px] font-medium text-muted-foreground hover:border-primary/40 hover:text-primary"
          >
            <Smartphone className="size-4" /> Field responder view
          </Link>
        </div>
      </div>
      {others.length > 0 && (
        <div className="relative mt-4 border-t border-border pt-3">
          <div className="mb-2 text-[13px] font-semibold text-foreground">
            Also waiting for help ({others.length}), most urgent first
          </div>
          <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {others.map((other) => (
              <li key={other.id}>
                <Link
                  to="/alerts"
                  search={{ target: other.id }}
                  className="flex items-center gap-3 rounded-md border border-border bg-background/50 px-3 py-2 hover:border-primary/40"
                >
                  <User className="size-4 shrink-0 text-destructive" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{other.id}</span>
                    <span className="block truncate text-[12px] text-muted-foreground">
                      {other.assessment
                        ? `${PRIORITY_LABEL[other.assessment.priority]} · ${other.assessment.label}`
                        : "Confirmed person"}{" "}
                      · {STATUS_TEXT[other.status]?.split(" — ")[0]}
                    </span>
                  </span>
                  <ArrowRight className="size-4 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
