import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { ArrowRight, Check, PartyPopper } from "lucide-react";
import { useMission } from "@/lib/mission-store";
import { cn } from "@/lib/utils";
import { deriveRescueWorkflow, type WorkflowStep } from "@/domain/mission/rescue-workflow";

const REVIEWED_KEY = "aegis.workflow.reviewed";

function StepLink({
  step,
  targetId,
  className,
  children,
}: {
  step: WorkflowStep;
  targetId: string | undefined;
  className: string;
  children: React.ReactNode;
}) {
  if (step.to === "/alerts")
    return (
      <Link to="/alerts" search={targetId ? { target: targetId } : {}} className={className}>
        {children}
      </Link>
    );
  return (
    <Link to={step.to} className={className}>
      {children}
    </Link>
  );
}

/**
 * Shows the end-to-end rescue flow on every page (detect → respond → supply → authorize →
 * dispatch → deliver → review) and links each step to the page where it is done.
 */
export function WorkflowRail() {
  const { verifiedRescueTargets, alerts } = useMission();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [reviewed, setReviewed] = useState<string | null>(null);

  useEffect(() => setReviewed(window.sessionStorage.getItem(REVIEWED_KEY)), []);

  const base = useMemo(
    () => deriveRescueWorkflow(verifiedRescueTargets, alerts),
    [alerts, verifiedRescueTargets],
  );
  const targetId = base.target?.id;
  const delivered = base.target?.status === "DELIVERED";

  // Opening Mission History after a delivery completes the final "Review" step.
  useEffect(() => {
    if (pathname === "/history" && delivered && targetId && reviewed !== targetId) {
      window.sessionStorage.setItem(REVIEWED_KEY, targetId);
      setReviewed(targetId);
    }
  }, [delivered, pathname, reviewed, targetId]);

  const workflow = useMemo(
    () => deriveRescueWorkflow(verifiedRescueTargets, alerts, !!targetId && reviewed === targetId),
    [alerts, reviewed, targetId, verifiedRescueTargets],
  );
  const { next } = workflow;

  // Celebrate only when this screen watched the rescue go from "not delivered" to "delivered".
  // A refresh loads an already-delivered rescue from the server: that must not celebrate again.
  const [celebrate, setCelebrate] = useState(false);
  const status = base.target?.status;
  const deliveredAt = base.target?.deliveredAt;
  const lastSeen = useRef<{ id: string | undefined; status: string | undefined }>({
    id: undefined,
    status: undefined,
  });
  useEffect(() => {
    const previous = lastSeen.current;
    lastSeen.current = { id: targetId, status };
    const sameRescue = !!targetId && previous.id === targetId;
    const justDelivered =
      status === "DELIVERED" && (!deliveredAt || Date.now() - Date.parse(deliveredAt) < 60_000);
    if (
      sameRescue &&
      previous.status !== undefined &&
      previous.status !== "DELIVERED" &&
      justDelivered
    )
      setCelebrate(true);
  }, [deliveredAt, status, targetId]);
  useEffect(() => {
    if (!celebrate) return;
    const timer = window.setTimeout(() => setCelebrate(false), 4200);
    return () => window.clearTimeout(timer);
  }, [celebrate]);

  return (
    <nav
      aria-label="Rescue workflow"
      className="flex h-11 shrink-0 items-center gap-3 overflow-x-auto whitespace-nowrap border-b border-border bg-surface/60 px-4"
    >
      <div className="shrink-0 leading-tight">
        <div className="label-xs">Rescue workflow</div>
        <div className="num text-[11px] font-semibold text-foreground">
          {targetId ?? "No target yet"}
        </div>
      </div>
      <ol className="flex min-w-0 items-center gap-1">
        {workflow.steps.map((step, index) => (
          <li key={step.key} className="flex items-center gap-1">
            {index > 0 && (
              <span
                aria-hidden
                className={cn(
                  "h-px w-2 2xl:w-5",
                  step.state === "todo" ? "bg-border" : "bg-primary/60",
                )}
              />
            )}
            <StepLink
              step={step}
              targetId={targetId}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-sm border px-2 py-1 text-[11px] font-medium transition-colors",
                step.state === "done" &&
                  "border-success/40 bg-success/10 text-success hover:bg-success/20",
                step.state === "current" &&
                  "border-primary bg-primary/15 text-primary shadow-[0_0_0_1px_var(--color-primary)] hover:bg-primary/25",
                step.state === "todo" &&
                  "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              <span
                className={cn(
                  "grid size-4 place-items-center rounded-full text-[9px] font-bold",
                  step.state === "done" ? "bg-success/25" : "bg-elevated",
                )}
              >
                {step.state === "done" ? <Check className="size-3" /> : index + 1}
              </span>
              <span className={cn(step.state === "current" ? "inline" : "hidden xl:inline")}>
                {step.label}
              </span>
              {step.state === "current" && <span className="sr-only">(current step)</span>}
            </StepLink>
          </li>
        ))}
      </ol>
      {celebrate && targetId && (
        <RescueCelebration
          targetId={targetId}
          helped={verifiedRescueTargets.filter((t) => t.status === "DELIVERED").length}
        />
      )}
      <div className="ml-auto shrink-0">
        {next ? (
          <StepLink
            step={next}
            targetId={targetId}
            className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-3 py-1.5 text-[12px] font-semibold text-primary-foreground hover:bg-primary/90"
          >
            Next: {next.action} <ArrowRight className="size-3.5" />
          </StepLink>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-success">
            <Check className="size-4" /> Rescue complete
          </span>
        )}
      </div>
    </nav>
  );
}

const CONFETTI_COLORS = ["var(--success)", "var(--primary)", "var(--warning)", "#ffffff"];

/** Brief full-screen burst and banner when supplies reach the person. */
function RescueCelebration({ targetId, helped }: { targetId: string; helped: number }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: 48 }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 0.6,
        duration: 1.8 + Math.random() * 1.4,
        rotate: Math.random() * 360,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      })),
    [],
  );
  return (
    <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden" role="status">
      {pieces.map((piece, i) => (
        <span
          key={i}
          className="confetti-piece absolute top-0 block h-3 w-1.5 rounded-[1px]"
          style={{
            left: `${piece.left}%`,
            background: piece.color,
            animationDelay: `${piece.delay}s`,
            animationDuration: `${piece.duration}s`,
            transform: `rotate(${piece.rotate}deg)`,
          }}
        />
      ))}
      <div className="absolute left-1/2 top-24 -translate-x-1/2 animate-[pop-in_400ms_cubic-bezier(.2,1.4,.4,1)] rounded-lg border border-success/50 bg-background/95 px-6 py-4 text-center shadow-2xl">
        <PartyPopper className="mx-auto mb-1 size-7 text-success" />
        <div className="font-display text-xl font-bold text-success">Supplies delivered</div>
        <div className="text-sm text-muted-foreground">
          {helped > 1
            ? `All ${helped} people have received help. The full mission record is ready to review.`
            : `${targetId} has received help. The full mission record is ready to review.`}
        </div>
      </div>
    </div>
  );
}
