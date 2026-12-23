import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { ArrowRight, Check, PartyPopper } from "lucide-react";
import { useMission } from "@/lib/mission-store";
import { cn } from "@/lib/utils";
import { deriveRescueWorkflow, type WorkflowStep } from "@/domain/mission/rescue-workflow";
import { OPEN_RESCUE_TARGET_EVENT } from "@/lib/presenter-bus";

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
      <Link
        to="/alerts"
        search={targetId ? { target: targetId } : {}}
        className={className}
        // Already on the board with the same link: ask it to open the card again.
        onClick={() =>
          targetId &&
          window.dispatchEvent(new CustomEvent(OPEN_RESCUE_TARGET_EVENT, { detail: targetId }))
        }
      >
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
 * The end-to-end rescue flow (detect → respond → supply → authorize → dispatch → deliver →
 * review) as numbered steps in the console header, each linking to the page where it is done,
 * followed by the one next action.
 */
export function WorkflowProgress() {
  const { verifiedRescueTargets, alerts, fleet } = useMission();
  const courierDelivers = !!fleet?.available;
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [reviewed, setReviewed] = useState<string | null>(null);

  useEffect(() => setReviewed(window.sessionStorage.getItem(REVIEWED_KEY)), []);

  const base = useMemo(
    () => deriveRescueWorkflow(verifiedRescueTargets, alerts, false, courierDelivers),
    [alerts, courierDelivers, verifiedRescueTargets],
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
    () =>
      deriveRescueWorkflow(
        verifiedRescueTargets,
        alerts,
        !!targetId && reviewed === targetId,
        courierDelivers,
      ),
    [alerts, courierDelivers, reviewed, targetId, verifiedRescueTargets],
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
    <nav aria-label="Rescue workflow" className="flex min-w-0 flex-1 items-center gap-3">
      <div className="hidden shrink-0 leading-tight 2xl:block">
        <div className="text-xs text-muted-foreground">
          {targetId ? "Current rescue" : "Rescue workflow"}
        </div>
        <div className="num truncate text-sm font-semibold text-foreground">
          {targetId ?? "No one found yet"}
        </div>
      </div>
      {/* On a phone there is room only for the next action. */}
      <ol className="hidden shrink-0 items-center sm:flex">
        {workflow.steps.map((step, index) => (
          <li key={step.key} className="flex items-center">
            {index > 0 && (
              <span
                aria-hidden
                className={cn(
                  "h-0.5 w-2 rounded-full sm:w-3",
                  step.state === "todo" ? "bg-border" : "bg-success/60",
                )}
              />
            )}
            <StepLink
              step={step}
              targetId={targetId}
              className={cn(
                "group inline-flex h-7 items-center gap-1.5 rounded-full text-xs font-semibold transition-colors",
                step.state === "current" ? "pr-2.5" : "",
              )}
            >
              <span
                title={`${index + 1}. ${step.label}${step.state === "done" ? " (done)" : ""}`}
                className={cn(
                  "grid size-7 place-items-center rounded-full border transition-colors",
                  step.state === "done" &&
                    "border-success/40 bg-success/15 text-success group-hover:bg-success/25",
                  step.state === "current" && "border-primary bg-primary text-primary-foreground",
                  step.state === "todo" &&
                    "border-border text-muted-foreground group-hover:border-foreground/30 group-hover:text-foreground",
                )}
              >
                {step.state === "done" ? <Check className="size-3.5" /> : index + 1}
              </span>
              <span
                className={cn(
                  step.state === "current" ? "text-foreground" : "sr-only",
                  step.state === "current" && "hidden 2xl:inline",
                )}
              >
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
      <div className="min-w-0 shrink">
        {next ? (
          <StepLink
            step={next}
            targetId={targetId}
            className="inline-flex h-9 max-w-full items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            <span className="truncate">
              <span className="hidden 2xl:inline">Next: </span>
              {next.action}
            </span>
            <ArrowRight className="size-4 shrink-0" />
          </StepLink>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-success">
            <Check className="size-4" /> Rescue complete
          </span>
        )}
      </div>
    </nav>
  );
}

const CONFETTI_COLORS = ["var(--success)", "var(--primary)", "var(--warning)", "var(--foreground)"];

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
      <div className="absolute left-1/2 top-24 -translate-x-1/2 animate-[pop-in_400ms_cubic-bezier(.2,1.4,.4,1)] rounded-xl border border-success/50 bg-card px-6 py-4 text-center shadow-[var(--shadow-float)]">
        <PartyPopper className="mx-auto mb-1 size-7 text-success" />
        <div className="text-xl font-bold text-success">Supplies delivered</div>
        <div className="text-sm text-muted-foreground">
          {helped > 1
            ? `All ${helped} people have received help. The full mission record is ready to review.`
            : `${targetId} has received help. The full mission record is ready to review.`}
        </div>
      </div>
    </div>
  );
}
