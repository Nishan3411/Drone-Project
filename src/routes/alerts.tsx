import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { findRescueAlert, isPersistedAlert } from "@/domain/mission/rescue-workflow";
import { Panel, StatusBadge, DataRow } from "@/components/aegis/primitives";
import { severityMeta } from "@/components/aegis/alert-meta";
import { RescueBoard } from "@/components/aegis/rescue-board";
import { PersonAvatar } from "@/components/aegis/person";
import {
  TONE_TEXT,
  formatElapsed,
  needLabel,
  personStatus,
  personTone,
  useNow,
  waitedMs,
} from "@/components/aegis/person-status";
import { useMission } from "@/lib/mission-store";
import type { AlertItem, RescuePayloadKind, VerifiedRescueTarget } from "@/lib/mission-types";
import { cn, humanize, sentenceCase } from "@/lib/utils";
import { alertService } from "@/services/api/alert-service";
import { courierStatusFor } from "@/services/api/fleet-service";
import { missionService } from "@/services/api/mission-service";
import { useAuth } from "@/lib/auth-context";
import { OPEN_RESCUE_TARGET_EVENT } from "@/lib/presenter-bus";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { CheckCircle2, ExternalLink, PackagePlus, ScanSearch, Truck } from "lucide-react";

export const Route = createFileRoute("/alerts")({
  head: () => ({
    meta: [
      { title: "Rescue board — AeroGuard" },
      {
        name: "description",
        content:
          "Every person the drones found, from first alert to kit delivered, with the next action for each.",
      },
      { property: "og:title", content: "Rescue board — AeroGuard" },
    ],
  }),
  // ?target=RESCUE-01 opens that person's card directly (used by the workflow links).
  validateSearch: (search: Record<string, unknown>): { target?: string } =>
    typeof search["target"] === "string" ? { target: search["target"] } : {},
  component: AlertsPage,
});

const FILTERS = [
  "All",
  "Critical",
  "Warning",
  "Detection",
  "System",
  "Payload",
  "Navigation",
  "Created",
  "Acknowledged",
  "Assigned",
  "In Progress",
  "Resolved",
  "Escalated",
  "Cancelled",
] as const;

const FILTER_GROUPS: { label: string; options: (typeof FILTERS)[number][] }[] = [
  { label: "Severity", options: ["Critical", "Warning"] },
  { label: "Category", options: ["Detection", "System", "Payload", "Navigation"] },
  {
    label: "Status",
    options: [
      "Created",
      "Acknowledged",
      "Assigned",
      "In Progress",
      "Resolved",
      "Escalated",
      "Cancelled",
    ],
  },
];

const STAGES = ["PENDING", "AUTHORIZED", "DISPATCHED", "DELIVERED"] as const;

const textArea =
  "w-full rounded-md border border-input bg-background p-2 text-sm text-foreground placeholder:text-muted-foreground";

/** The server asks for at least this many characters. */
const MIN_REASON = 15;

function AlertsPage() {
  const { user } = useAuth();
  const {
    alerts,
    verifiedRescueTargets,
    createRescueSupplyMission,
    authorizeRescueDelivery,
    dispatchRescueDelivery,
    completeRescueDelivery,
    hydrateRescueWorkflow,
    fleet,
  } = useMission();
  const now = useNow();
  const courierId = fleet?.available ? fleet.courier.id : undefined;
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const [open, setOpen] = useState<AlertItem | null>(null);
  const [payloadKind, setPayloadKind] = useState<RescuePayloadKind>("medicine");
  const [quantity, setQuantity] = useState(1);
  const [workflowBusy, setWorkflowBusy] = useState(false);
  const [workflowError, setWorkflowError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [resolutionNote, setResolutionNote] = useState("");
  const [actionReason, setActionReason] = useState("");
  const [authorizationReason, setAuthorizationReason] = useState("");
  const [reasonAsked, setReasonAsked] = useState(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const rescueTarget = useMemo(
    () => verifiedRescueTargets.find((target) => target.id === open?.rescueTargetId),
    [open?.rescueTargetId, verifiedRescueTargets],
  );
  // Start from the AI's suggestion for this person; the operator can change it.
  const suggestedKind = rescueTarget?.assessment?.payloadKind;
  useEffect(() => {
    if (suggestedKind) setPayloadKind(suggestedKind);
    setQuantity(1);
    setAuthorizationReason("");
    setReasonAsked(false);
  }, [rescueTarget?.id, suggestedKind]);
  const needsJustification = !!rescueTarget && rescueTarget.confidence < 90;
  const reasonMissing = needsJustification && authorizationReason.trim().length < MIN_REASON;
  const suggestedReason =
    rescueTarget?.assessment?.situation === "in_water"
      ? "I checked the drone photo: a person is cut off by flood water and needs help now."
      : "I checked the drone photo: this is a person who needs help.";
  // An approval is only good for a few minutes; after that the commander has to approve again.
  const approvalExpired =
    rescueTarget?.status === "AUTHORIZED" &&
    !!rescueTarget.authorizationExpiresAt &&
    Date.parse(rescueTarget.authorizationExpiresAt) <= now;
  const locationReady =
    !rescueTarget ||
    rescueTarget.simulatedLocation ||
    (rescueTarget.operatorConfirmed &&
      (rescueTarget.locationSource === "operator_selected" ||
        (rescueTarget.accuracyMeters !== null && rescueTarget.accuracyMeters <= 100)));
  const unitWeights: Record<RescuePayloadKind, number> = { food: 2, medicine: 1.5, rescue_kit: 3 };
  const capacityKg = 10;
  const totalWeightKg = quantity * unitWeights[payloadKind];

  useEffect(() => {
    void hydrateRescueWorkflow().catch(() => undefined);
  }, [hydrateRescueWorkflow]);

  // A person to open as soon as their alert exists on the server: from ?target=, a board card,
  // or the header's "Next" button while this page is already open.
  const { target: linkedTargetId } = Route.useSearch();
  const [requested, setRequested] = useState<string>();
  useEffect(() => {
    if (linkedTargetId) setRequested(linkedTargetId);
  }, [linkedTargetId]);
  useEffect(() => {
    const onOpen = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (id) setRequested(id);
    };
    window.addEventListener(OPEN_RESCUE_TARGET_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_RESCUE_TARGET_EVENT, onOpen);
  }, []);
  useEffect(() => {
    if (!requested) return;
    const target = verifiedRescueTargets.find((item) => item.id === requested);
    const match = target
      ? findRescueAlert(alerts, target)
      : alerts.find((item) => item.rescueTargetId === requested);
    // Wait for the server copy; the instant local copy cannot be acknowledged or resolved.
    if (!match || !isPersistedAlert(match)) return;
    setRequested(undefined);
    const rescueTargetId = target?.id ?? match.rescueTargetId;
    setOpen({ ...match, ...(rescueTargetId ? { rescueTargetId } : {}) });
  }, [alerts, requested, verifiedRescueTargets]);

  // Keep the open alert in step with the store, so changes made elsewhere (another operator,
  // the guided demo) show up in the sheet without reopening it.
  useEffect(() => {
    setOpen((current) => {
      if (!current) return current;
      const latest = alerts.find((item) => item.id === current.id);
      if (!latest || (latest.status === current.status && latest.updatedAt === current.updatedAt))
        return current;
      const rescueTargetId = current.rescueTargetId ?? latest.rescueTargetId;
      return { ...latest, ...(rescueTargetId ? { rescueTargetId } : {}) };
    });
  }, [alerts]);

  const openTarget = (target: VerifiedRescueTarget) => {
    setWorkflowError(undefined);
    setNotice(undefined);
    setRequested(target.id);
  };

  const runWorkflow = async (action: () => Promise<void>) => {
    setWorkflowBusy(true);
    setWorkflowError(undefined);
    setNotice(undefined);
    try {
      await action();
    } catch (error) {
      setWorkflowError(error instanceof Error ? error.message : "Rescue workflow failed");
    } finally {
      setWorkflowBusy(false);
    }
  };

  const runAlertAction = async (action: () => Promise<AlertItem>) => {
    setWorkflowBusy(true);
    setWorkflowError(undefined);
    setNotice(undefined);
    try {
      const updated = await action();
      await hydrateRescueWorkflow();
      setOpen((current) => {
        const rescueTargetId = current?.rescueTargetId ?? updated.rescueTargetId;
        return { ...updated, ...(rescueTargetId ? { rescueTargetId } : {}) };
      });
    } catch (error) {
      setWorkflowError(
        error instanceof Error ? error.message : "Unable to update alert. Please try again.",
      );
      await hydrateRescueWorkflow().catch(() => undefined);
    } finally {
      setWorkflowBusy(false);
    }
  };

  const rows = alerts.filter((a) => {
    if (filter === "All") return true;
    if (filter === "Critical") return a.severity === "CRITICAL" || a.severity === "HIGH";
    if (filter === "Warning") return a.severity === "WARNING";
    const statusFilter = filter.toUpperCase().replaceAll(" ", "_");
    if (
      [
        "CREATED",
        "ACKNOWLEDGED",
        "ASSIGNED",
        "IN_PROGRESS",
        "RESOLVED",
        "ESCALATED",
        "CANCELLED",
      ].includes(statusFilter)
    )
      return a.status === statusFilter;
    return a.category === filter;
  });
  const activeAlerts = alerts.filter((a) => !["RESOLVED", "CANCELLED"].includes(a.status)).length;
  const canOperate = ["operator", "commander"].includes(user?.role ?? "");
  const tone = rescueTarget ? personTone(rescueTarget) : undefined;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Rescue board</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Every person the drones found, from first alert to kit delivered. Open a card to take
            the next step.
          </p>
        </div>
        <Button asChild variant="outline">
          <Link to="/detection">
            <ScanSearch /> Find more people
          </Link>
        </Button>
      </header>

      {verifiedRescueTargets.length > 0 ? (
        <RescueBoard
          targets={verifiedRescueTargets}
          alerts={alerts}
          fleet={fleet}
          onOpen={openTarget}
        />
      ) : (
        <div className="panel flex flex-col items-center px-6 py-12 text-center">
          <CheckCircle2 className="mb-3 size-8 text-muted-foreground" aria-hidden />
          <h2 className="text-base font-semibold">No one is waiting for help</h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            When the AI finds a person and an operator confirms them, their card appears here and
            moves across the board as the rescue goes on.
          </p>
          <Button asChild className="mt-4">
            <Link to="/detection">
              <ScanSearch /> Scan for people
            </Link>
          </Button>
        </div>
      )}

      <Panel
        title="All alerts"
        eyebrow={`${rows.length} shown · ${activeAlerts} open`}
        action={
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            Show
            <select
              value={filter}
              onChange={(event) => setFilter(event.target.value as (typeof FILTERS)[number])}
              className="h-8 rounded-md border border-input bg-background px-2 text-sm text-foreground"
            >
              <option value="All">All alerts</option>
              {FILTER_GROUPS.map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.options.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        }
        bodyClassName="overflow-x-auto"
      >
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-border text-xs text-muted-foreground">
              {["Time", "Severity", "Alert", "AI confidence", "Assigned", "Status", ""].map((h) => (
                <th key={h || "action"} className="px-4 py-2.5 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => {
              const meta = severityMeta[a.severity];
              return (
                <tr
                  key={a.id}
                  className="animate-enter border-b border-border/60 transition-colors hover:bg-accent/40"
                >
                  <td className="num whitespace-nowrap px-4 py-2.5 text-xs text-muted-foreground">
                    {a.time}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 text-xs font-medium",
                        meta.tone,
                      )}
                    >
                      <meta.icon className="size-3.5" />
                      {meta.label}
                    </span>
                  </td>
                  <td className="min-w-[16rem] px-4 py-2.5">
                    <div className="font-medium">{sentenceCase(a.title)}</div>
                    <div className="line-clamp-2 text-xs text-muted-foreground">{a.message}</div>
                  </td>
                  <td className="num whitespace-nowrap px-4 py-2.5 text-xs text-muted-foreground">
                    {a.confidence == null ? "—" : `${Number(a.confidence).toFixed(1)}%`}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted-foreground">
                    {a.assignedToName ?? "Unassigned"}
                  </td>
                  <td className="px-4 py-2.5">
                    <StatusBadge
                      tone={
                        a.status === "CREATED"
                          ? a.severity === "CRITICAL"
                            ? "critical"
                            : "warning"
                          : a.status === "RESOLVED"
                            ? "success"
                            : "neutral"
                      }
                    >
                      {a.status}
                    </StatusBadge>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Button variant="outline" size="sm" onClick={() => setOpen(a)}>
                      Inspect
                    </Button>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-sm text-muted-foreground">
                  {filter === "All"
                    ? "No alerts for this mission."
                    : `No ${filter.toLowerCase()} alerts.`}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Panel>

      <Sheet
        open={!!open}
        onOpenChange={(v) => {
          if (!v) {
            setOpen(null);
            setNotice(undefined);
            setWorkflowError(undefined);
          }
        }}
      >
        <SheetContent className="h-dvh w-full overflow-y-auto overscroll-contain border-border bg-card p-0 sm:max-w-[28rem]">
          {open && (
            <div className="space-y-5 p-5 pb-10">
              <SheetHeader className="p-0 text-left">
                {rescueTarget ? (
                  <div className="flex items-center gap-4">
                    <PersonAvatar target={rescueTarget} size="xl" />
                    <div className="min-w-0">
                      <SheetTitle className="num text-xl">{rescueTarget.id}</SheetTitle>
                      <SheetDescription asChild>
                        <div>
                          <div className={cn("text-sm font-medium", tone && TONE_TEXT[tone])}>
                            {needLabel(rescueTarget)}
                          </div>
                          <div className="num text-xs text-muted-foreground">
                            {rescueTarget.status === "DELIVERED" ? "Helped in " : "Waiting "}
                            {formatElapsed(waitedMs(rescueTarget, now))}
                          </div>
                        </div>
                      </SheetDescription>
                    </div>
                  </div>
                ) : (
                  <>
                    <SheetTitle className="text-lg">{sentenceCase(open.title)}</SheetTitle>
                    <SheetDescription>{open.message}</SheetDescription>
                  </>
                )}
              </SheetHeader>

              {workflowError && (
                <p role="alert" className="text-sm text-destructive">
                  {workflowError}
                </p>
              )}

              {rescueTarget && (
                <section className="space-y-3" aria-label="Rescue">
                  <div className="rounded-lg bg-elevated/60 px-3 py-2.5 text-sm">
                    <div className="font-medium">
                      {approvalExpired
                        ? "Approval ran out, approve again"
                        : personStatus(rescueTarget, fleet)}
                    </div>
                    {rescueTarget.supplyMissionId && (
                      <ol className="mt-2 flex flex-wrap gap-1" aria-label="Delivery progress">
                        {STAGES.map((stage) => {
                          const reached =
                            STAGES.indexOf(rescueTarget.status as (typeof STAGES)[number]) >=
                            STAGES.indexOf(stage);
                          return (
                            <li
                              key={stage}
                              className={cn(
                                "rounded-full px-2 py-0.5 text-xs font-medium",
                                reached
                                  ? "bg-success/15 text-success"
                                  : "bg-background text-muted-foreground",
                              )}
                            >
                              {humanize(stage)}
                            </li>
                          );
                        })}
                      </ol>
                    )}
                  </div>

                  {rescueTarget.status === "VERIFIED" && canOperate && (
                    <div className="space-y-3 rounded-lg border border-border p-3">
                      <h3 className="text-sm font-semibold">Plan the kit</h3>
                      {rescueTarget.assessment && (
                        <div className="text-xs text-muted-foreground">
                          AI suggestion:{" "}
                          <span className="font-medium text-foreground">
                            {rescueTarget.assessment.label}
                          </span>
                          <ul className="mt-1 list-disc pl-4">
                            {rescueTarget.assessment.reasons.map((reason) => (
                              <li key={reason}>{reason}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <div className="grid grid-cols-[1fr_6rem] gap-2">
                        <label className="block text-xs font-medium text-muted-foreground">
                          Required payload
                          <select
                            value={payloadKind}
                            onChange={(event) =>
                              setPayloadKind(event.target.value as RescuePayloadKind)
                            }
                            className="mt-1 h-10 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
                          >
                            <option value="medicine">Medicine</option>
                            <option value="food">Food and water</option>
                            <option value="rescue_kit">Rescue kit</option>
                          </select>
                        </label>
                        <label className="block text-xs font-medium text-muted-foreground">
                          Quantity
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={quantity}
                            onChange={(event) => setQuantity(Number(event.target.value))}
                            className="num mt-1 h-10 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
                          />
                        </label>
                      </div>
                      <div
                        className={cn(
                          "num text-xs",
                          totalWeightKg <= capacityKg && quantity > 0
                            ? "text-muted-foreground"
                            : "font-semibold text-destructive",
                        )}
                      >
                        {quantity} × {unitWeights[payloadKind]} kg = {totalWeightKg.toFixed(1)} kg
                        of {capacityKg} kg ·{" "}
                        {totalWeightKg <= capacityKg && quantity > 0
                          ? "fits the courier"
                          : "too heavy for one drone"}
                      </div>
                      <Button
                        className="w-full"
                        disabled={
                          workflowBusy ||
                          !locationReady ||
                          quantity <= 0 ||
                          totalWeightKg > capacityKg
                        }
                        onClick={() =>
                          void runWorkflow(() =>
                            createRescueSupplyMission(rescueTarget.id, payloadKind, quantity),
                          )
                        }
                      >
                        <PackagePlus /> Create supply mission
                      </Button>
                      {!locationReady && (
                        <p className="text-xs text-warning">
                          Planning is blocked until the operator confirms a device location accurate
                          to 100 m or better.
                        </p>
                      )}
                    </div>
                  )}

                  {(rescueTarget.status === "PENDING" || approvalExpired) &&
                    user?.role === "commander" && (
                      <form
                        className="space-y-2 rounded-lg border border-border p-3"
                        onSubmit={(event) => {
                          event.preventDefault();
                          if (reasonMissing) {
                            setReasonAsked(true);
                            reasonRef.current?.focus();
                            return;
                          }
                          void runWorkflow(() =>
                            authorizeRescueDelivery(
                              rescueTarget.id,
                              needsJustification ? authorizationReason.trim() : undefined,
                            ),
                          );
                        }}
                      >
                        <h3 className="text-sm font-semibold">
                          {approvalExpired ? "Approve the delivery again" : "Approve the delivery"}
                        </h3>
                        {approvalExpired && (
                          <p className="text-xs text-warning">
                            The last approval ran out before the courier left.
                          </p>
                        )}
                        {needsJustification && (
                          <>
                            <label className="block text-xs text-muted-foreground">
                              AI confidence is{" "}
                              <span className="font-semibold text-warning">
                                {rescueTarget.confidence.toFixed(1)}%
                              </span>{" "}
                              (below 90%), so write why this delivery is needed. It is saved in the
                              audit log.
                              <textarea
                                ref={reasonRef}
                                aria-label="Authorization justification"
                                aria-describedby="authorization-reason-hint"
                                aria-invalid={reasonAsked && reasonMissing}
                                value={authorizationReason}
                                onChange={(event) => setAuthorizationReason(event.target.value)}
                                placeholder="Type your reason here"
                                className={cn(
                                  textArea,
                                  "mt-1 min-h-16",
                                  reasonAsked && reasonMissing && "border-destructive",
                                )}
                              />
                            </label>
                            <p
                              id="authorization-reason-hint"
                              role={reasonAsked && reasonMissing ? "alert" : undefined}
                              className={cn(
                                "text-xs",
                                !reasonMissing
                                  ? "text-success"
                                  : reasonAsked
                                    ? "font-medium text-destructive"
                                    : "text-muted-foreground",
                              )}
                            >
                              {reasonMissing
                                ? `Write a reason first: at least ${MIN_REASON} characters (${authorizationReason.trim().length} so far).`
                                : "Reason added. You can authorize now."}
                            </p>
                            {reasonMissing && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-auto w-full whitespace-normal py-1.5 text-left text-xs"
                                onClick={() => setAuthorizationReason(suggestedReason)}
                              >
                                Use: “{suggestedReason}”
                              </Button>
                            )}
                          </>
                        )}
                        <Button type="submit" className="w-full" disabled={workflowBusy}>
                          <CheckCircle2 /> Authorize simulated delivery
                        </Button>
                      </form>
                    )}

                  {rescueTarget.status === "AUTHORIZED" &&
                    !approvalExpired &&
                    user?.role === "commander" && (
                      <Button
                        className="w-full"
                        disabled={workflowBusy}
                        onClick={() =>
                          void runWorkflow(() => dispatchRescueDelivery(rescueTarget.id))
                        }
                      >
                        <Truck />
                        {courierId
                          ? `Dispatch courier ${courierId} — simulation`
                          : "Dispatch supply — simulation"}
                      </Button>
                    )}

                  {rescueTarget.status === "DISPATCHED" && courierId && (
                    <div
                      role="status"
                      className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm font-medium text-warning"
                    >
                      <Truck className="size-4 shrink-0 animate-pulse" />
                      {courierStatusFor(fleet, rescueTarget.supplyMissionId) ??
                        `Kit handed to courier ${courierId}`}
                    </div>
                  )}
                  {rescueTarget.status === "DISPATCHED" && user?.role === "commander" && (
                    <Button
                      className="w-full"
                      variant={courierId ? "outline" : "default"}
                      disabled={workflowBusy}
                      onClick={() =>
                        void runWorkflow(() => completeRescueDelivery(rescueTarget.id))
                      }
                      title={
                        courierId
                          ? "Use only if a ground team confirms the person already has the kit; the courier will skip this drop."
                          : undefined
                      }
                    >
                      {courierId ? "Ground team confirmed delivery" : "Confirm simulated delivery"}
                    </Button>
                  )}

                  {rescueTarget.status === "DELIVERED" && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-center gap-2 rounded-lg border border-success/40 bg-success/10 px-3 py-2.5 text-sm font-semibold text-success">
                        <CheckCircle2 className="size-4" />
                        <span>Simulated delivery confirmed</span>
                      </div>
                      <Button asChild variant="outline" className="w-full">
                        <Link to="/history">View the mission record</Link>
                      </Button>
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Simulation: no command is sent to real drone hardware.
                  </p>
                </section>
              )}

              <section className="space-y-2" aria-label="Alert actions">
                <h3 className="text-sm font-semibold">Alert</h3>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <StatusBadge tone={open.status === "RESOLVED" ? "success" : "neutral"}>
                    {open.status}
                  </StatusBadge>
                  <span>
                    {open.assignedToName ? `Assigned to ${open.assignedToName}` : "Not assigned"}
                  </span>
                </div>
                {open.status === "CREATED" && canOperate && (
                  <Button
                    className="w-full"
                    variant={rescueTarget ? "secondary" : "default"}
                    disabled={workflowBusy}
                    onClick={() => void runAlertAction(() => alertService.acknowledge(open.id))}
                  >
                    Acknowledge alert
                  </Button>
                )}
                {open.status === "ACKNOWLEDGED" && user?.role === "commander" && (
                  <Button
                    className="w-full"
                    variant="secondary"
                    disabled={workflowBusy}
                    onClick={() => void runAlertAction(() => alertService.assign(open.id, user.id))}
                  >
                    Assign to me
                  </Button>
                )}
                {open.status === "ASSIGNED" && canOperate && (
                  <Button
                    className="w-full"
                    variant="secondary"
                    disabled={workflowBusy}
                    onClick={() => void runAlertAction(() => alertService.start(open.id))}
                  >
                    Start response
                  </Button>
                )}
                {open.status === "IN_PROGRESS" && canOperate && (
                  <>
                    <Button
                      className="w-full"
                      variant="outline"
                      disabled={workflowBusy}
                      onClick={() =>
                        void runWorkflow(async () => {
                          const mission = await missionService.create({
                            alertId: open.id,
                            name: `Rescue response ${open.id}`,
                            type: "RESCUE_SUPPLY",
                            operationArea: open.coords,
                            priority: open.severity === "CRITICAL" ? "CRITICAL" : "HIGH",
                          });
                          setNotice(
                            `Mission ${mission.id} created. Plan its route in Map & missions.`,
                          );
                        })
                      }
                    >
                      Create response mission
                    </Button>
                    <label className="block text-xs text-muted-foreground">
                      How was it resolved?
                      <textarea
                        aria-label="Resolution note"
                        value={resolutionNote}
                        onChange={(event) => setResolutionNote(event.target.value)}
                        placeholder="Describe the verified resolution (at least 10 characters)"
                        className={cn(textArea, "mt-1 min-h-20")}
                      />
                    </label>
                    <Button
                      className="w-full"
                      variant="secondary"
                      disabled={workflowBusy || resolutionNote.trim().length < 10}
                      onClick={() =>
                        void runAlertAction(() => alertService.resolve(open.id, resolutionNote))
                      }
                    >
                      Resolve alert
                    </Button>
                  </>
                )}
                {user?.role === "commander" && !["RESOLVED", "CANCELLED"].includes(open.status) && (
                  <details className="rounded-lg border border-border p-3">
                    <summary className="text-sm font-medium text-muted-foreground hover:text-foreground">
                      Escalate or cancel
                    </summary>
                    <div className="mt-2 space-y-2">
                      <textarea
                        aria-label="Escalation or cancellation reason"
                        value={actionReason}
                        onChange={(event) => setActionReason(event.target.value)}
                        placeholder="Operational reason (at least 10 characters)"
                        className={cn(textArea, "min-h-16")}
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          variant="outline"
                          disabled={workflowBusy || actionReason.trim().length < 10}
                          onClick={() =>
                            void runAlertAction(() => alertService.escalate(open.id, actionReason))
                          }
                        >
                          Escalate
                        </Button>
                        <Button
                          variant="outline"
                          className="text-destructive"
                          disabled={workflowBusy || actionReason.trim().length < 10}
                          onClick={() =>
                            void runAlertAction(() => alertService.cancel(open.id, actionReason))
                          }
                        >
                          Cancel alert
                        </Button>
                      </div>
                    </div>
                  </details>
                )}
              </section>

              {notice && (
                <p role="status" className="rounded-lg bg-elevated/60 px-3 py-2 text-sm">
                  {notice}
                </p>
              )}

              <details className="rounded-lg border border-border p-3" open={!rescueTarget}>
                <summary className="text-sm font-medium text-muted-foreground hover:text-foreground">
                  Details and timeline
                </summary>
                <div className="mt-2">
                  {rescueTarget && (
                    <>
                      <DataRow
                        label="AI confidence"
                        value={`${rescueTarget.confidence.toFixed(1)}%`}
                        tone={rescueTarget.confidence >= 90 ? "success" : "warning"}
                      />
                      <DataRow
                        label="Position"
                        value={`${rescueTarget.lat.toFixed(6)}, ${rescueTarget.lng.toFixed(6)}`}
                      />
                      <DataRow
                        label="Position source"
                        value={`${humanize(
                          (
                            rescueTarget.locationSource ??
                            (rescueTarget.simulatedLocation ? "simulated" : "device_gps")
                          ).toUpperCase(),
                        )}${
                          rescueTarget.accuracyMeters !== null
                            ? ` ±${Math.round(rescueTarget.accuracyMeters)} m`
                            : ""
                        }`}
                      />
                      <DataRow label="Workflow status" value={humanize(rescueTarget.status)} />
                      {rescueTarget.quantity != null && (
                        <DataRow
                          label="Kit"
                          value={`${rescueTarget.quantity}× ${rescueTarget.payloadName ?? rescueTarget.payloadKind ?? "Supply"} · ${Number(rescueTarget.totalWeightKg ?? 0).toFixed(1)} kg`}
                        />
                      )}
                    </>
                  )}
                  <DataRow label="Alert" value={open.id} />
                  <DataRow label="Severity" value={severityMeta[open.severity].label} />
                  <DataRow label="Category" value={open.category} />
                  <DataRow label="Status" value={humanize(open.status)} />
                  <DataRow label="Mission" value={open.mission} />
                  <div className="mt-3 space-y-1">
                    {[
                      ["Alert created", open.createdAt],
                      ["Acknowledged", open.acknowledgedAt],
                      [
                        open.assignedToName ? `Assigned to ${open.assignedToName}` : "Assigned",
                        open.assignedAt,
                      ],
                      ["Response started", open.startedAt],
                      ["Escalated", open.escalatedAt],
                      ["Resolved", open.resolvedAt],
                      ["Cancelled", open.cancelledAt],
                    ]
                      .filter((entry) => entry[1])
                      .map(([label, timestamp]) => (
                        <div
                          key={String(label)}
                          className="flex justify-between gap-3 text-xs text-muted-foreground"
                        >
                          <span className="text-foreground">{label}</span>
                          <span className="num">
                            {new Date(String(timestamp)).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    {open.resolutionNote && (
                      <p className="pt-1 text-xs text-success">Resolution: {open.resolutionNote}</p>
                    )}
                  </div>
                  {rescueTarget && (
                    <a
                      href={`https://www.google.com/maps?q=${rescueTarget.lat},${rescueTarget.lng}`}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      Open position in Google Maps <ExternalLink className="size-3" />
                    </a>
                  )}
                </div>
              </details>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
