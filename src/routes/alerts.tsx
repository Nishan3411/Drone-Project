import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { findRescueAlert, isPersistedAlert } from "@/domain/mission/rescue-workflow";
import { Panel, StatusBadge, DataRow } from "@/components/aegis/primitives";
import { severityMeta } from "@/components/aegis/alert-timeline";
import { useMission } from "@/lib/mission-store";
import type { AlertItem, RescuePayloadKind } from "@/lib/mission-types";
import { cn } from "@/lib/utils";
import { alertService } from "@/services/api/alert-service";
import { missionService } from "@/services/api/mission-service";
import { useAuth } from "@/lib/auth-context";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  AlertOctagon,
  BellRing,
  CheckCircle2,
  PackagePlus,
  TriangleAlert,
  Truck,
} from "lucide-react";

export const Route = createFileRoute("/alerts")({
  head: () => ({
    meta: [
      { title: "Alert Center — AeroGuard" },
      {
        name: "description",
        content:
          "Incident console for detection, navigation, payload and system alerts with severity triage and operator acknowledgement.",
      },
      { property: "og:title", content: "Alert Center — AeroGuard" },
      {
        property: "og:description",
        content: "Triage live drone mission alerts by severity, category and status.",
      },
    ],
  }),
  // ?target=RESCUE-01 opens that rescue's alert directly (used by the workflow links).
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
  } = useMission();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const [open, setOpen] = useState<AlertItem | null>(null);
  const [payloadKind, setPayloadKind] = useState<RescuePayloadKind>("medicine");
  const [quantity, setQuantity] = useState(1);
  const [workflowBusy, setWorkflowBusy] = useState(false);
  const [workflowError, setWorkflowError] = useState<string>();
  const [resolutionNote, setResolutionNote] = useState("");
  const [actionReason, setActionReason] = useState("");
  const [authorizationReason, setAuthorizationReason] = useState("");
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
  }, [rescueTarget?.id, suggestedKind]);
  const needsJustification = !!rescueTarget && rescueTarget.confidence < 90;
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

  const { target: linkedTargetId } = Route.useSearch();
  const openedForTarget = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!linkedTargetId || openedForTarget.current === linkedTargetId) return;
    const target = verifiedRescueTargets.find((item) => item.id === linkedTargetId);
    const match = target
      ? findRescueAlert(alerts, target)
      : alerts.find((item) => item.rescueTargetId === linkedTargetId);
    // Wait for the server copy; the instant local copy cannot be acknowledged or resolved.
    if (!match || !isPersistedAlert(match)) return;
    openedForTarget.current = linkedTargetId;
    const rescueTargetId = target?.id ?? match.rescueTargetId;
    setOpen({ ...match, ...(rescueTargetId ? { rescueTargetId } : {}) });
  }, [alerts, linkedTargetId, verifiedRescueTargets]);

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

  const runWorkflow = async (action: () => Promise<void>) => {
    setWorkflowBusy(true);
    setWorkflowError(undefined);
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

  const metrics = [
    {
      label: "Active alerts",
      value: alerts.filter((a) => !["RESOLVED", "CANCELLED"].includes(a.status)).length,
      icon: BellRing,
      tone: "text-primary",
    },
    {
      label: "Critical",
      value: alerts.filter((a) => a.severity === "CRITICAL").length,
      icon: AlertOctagon,
      tone: "text-destructive",
    },
    {
      label: "Warnings",
      value: alerts.filter((a) => a.severity === "WARNING").length,
      icon: TriangleAlert,
      tone: "text-warning",
    },
    {
      label: "Resolved today",
      value: alerts.filter((a) => a.status === "RESOLVED").length,
      icon: CheckCircle2,
      tone: "text-success",
    },
  ];

  return (
    <div className="space-y-3">
      <div>
        <h1 className="font-display text-[28px] font-bold leading-tight">Alert Center</h1>
        <p className="text-[12px] text-muted-foreground">
          Incident triage across detection, navigation, payload and system channels.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {metrics.map((m) => (
          <div key={m.label} className="panel flex items-center gap-3 px-4 py-3">
            <m.icon className={cn("size-5", m.tone)} />
            <div>
              <div className="label-xs">{m.label}</div>
              <div className={cn("num text-[24px] font-semibold leading-none", m.tone)}>
                {m.value}
              </div>
            </div>
          </div>
        ))}
      </div>

      <Panel
        title="ALERT LOG"
        eyebrow={`${rows.length} records`}
        action={
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={cn(
                  "rounded-sm border px-2 py-0.5 text-[11px] font-semibold transition-colors",
                  filter === f
                    ? "border-primary/45 bg-primary/12 text-primary"
                    : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                {f}
              </button>
            ))}
          </div>
        }
        bodyClassName="overflow-x-auto"
      >
        <table className="w-full text-left text-[12px]">
          <thead>
            <tr className="border-b border-border text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
              {[
                "Time",
                "Severity",
                "Event",
                "Confidence / Activity",
                "Assigned",
                "Updated",
                "Status",
                "Action",
              ].map((h) => (
                <th key={h} className="px-4 py-2 font-semibold">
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
                  className="animate-enter border-b border-border/60 transition-colors hover:bg-elevated/50"
                >
                  <td className="num px-4 py-2 text-muted-foreground">{a.time}</td>
                  <td className="px-4 py-2">
                    <span className={cn("inline-flex items-center gap-1 font-bold", meta.tone)}>
                      <meta.icon className="size-3.5" />
                      {meta.label}
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    <div className="font-semibold">{a.title}</div>
                    <div className="text-[11px] text-muted-foreground">{a.message}</div>
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">
                    {a.confidence == null ? "—" : `${Number(a.confidence).toFixed(1)}%`}
                    <div>{a.activity ?? "No activity label"}</div>
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">
                    {a.assignedToName ?? "Unassigned"}
                  </td>
                  <td className="num px-4 py-2 text-muted-foreground">
                    {new Date(a.updatedAt ?? a.createdAt ?? Date.now()).toLocaleString()}
                  </td>
                  <td className="px-4 py-2">
                    <StatusBadge
                      tone={
                        a.status === "CREATED"
                          ? "warning"
                          : a.status === "RESOLVED"
                            ? "success"
                            : "neutral"
                      }
                    >
                      {a.status}
                    </StatusBadge>
                  </td>
                  <td className="px-4 py-2">
                    <button
                      onClick={() => setOpen(a)}
                      className="rounded-sm border border-border px-2 py-0.5 text-[11px] font-semibold text-muted-foreground hover:border-primary/40 hover:text-primary"
                    >
                      Inspect
                    </button>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-14 text-center">
                  <CheckCircle2 className="mx-auto mb-3 size-8 text-success/70" aria-hidden />
                  <div className="text-[13px] font-semibold text-foreground">
                    {filter === "All"
                      ? "No alerts for this mission"
                      : `No ${filter.toLowerCase()} alerts`}
                  </div>
                  <p className="mx-auto mt-1 max-w-md text-[12px] text-muted-foreground">
                    Alerts appear here when AI flags a person and an operator verifies it, or when
                    navigation, payload or system checks need attention.
                  </p>
                  <Link
                    to="/detection"
                    className="mt-4 inline-flex items-center gap-1.5 rounded-sm border border-primary/40 bg-primary/10 px-3 py-1.5 text-[12px] font-semibold text-primary hover:bg-primary/20"
                  >
                    Open Rescue Detection
                  </Link>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Panel>

      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        <SheetContent className="h-dvh w-full max-w-[420px] overflow-y-auto overscroll-contain border-border bg-card p-5 pb-10 sm:w-[420px] sm:max-w-[420px]">
          {open && (
            <>
              <SheetHeader className="p-0">
                <SheetTitle className="font-display text-[16px]">{open.title}</SheetTitle>
              </SheetHeader>
              <p className="mt-1 text-[12px] text-muted-foreground">{open.message}</p>
              <div className="mt-4">
                <DataRow label="Alert ID" value={open.id} />
                <DataRow label="Time" value={`${open.time} UTC`} />
                <DataRow label="Severity" value={open.severity} tone="warning" />
                <DataRow label="Category" value={open.category} />
                <DataRow label="Mission" value={open.mission} />
                <DataRow label="Coordinates" value={open.coords} tone="primary" />
                <DataRow label="Status" value={open.status} />
                <DataRow label="Assigned operator" value={open.assignedToName ?? "Not assigned"} />
              </div>
              <div className="mt-4 rounded-sm border border-border bg-elevated/40 p-3">
                <div className="label-xs mb-2">Alert timeline</div>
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
                      className="flex justify-between border-b border-border/50 py-1.5 text-[11px] last:border-0"
                    >
                      <span>{label}</span>
                      <span className="num text-muted-foreground">
                        {new Date(String(timestamp)).toLocaleString()}
                      </span>
                    </div>
                  ))}
                {open.resolutionNote && (
                  <p className="mt-2 text-[11px] text-success">Resolution: {open.resolutionNote}</p>
                )}
              </div>
              <div className="mt-4 rounded-sm border border-border bg-elevated/50 p-3 text-[11px] text-muted-foreground">
                Recommended response: verify onboard track continuity, confirm the drone remains
                inside the authorized corridor, and log operator acknowledgement in the mission
                record.
              </div>
              {rescueTarget && (
                <div className="mt-4 space-y-3 rounded-sm border border-destructive/35 bg-destructive/5 p-3">
                  <div>
                    <div className="label-xs text-destructive">Verified rescue target</div>
                    <div className="font-display text-sm font-semibold">{rescueTarget.id}</div>
                    <div className="text-[10px] font-semibold text-warning">
                      {(
                        rescueTarget.locationSource ??
                        (rescueTarget.simulatedLocation ? "simulated" : "device_gps")
                      )
                        .replaceAll("_", " ")
                        .toUpperCase()}
                      {rescueTarget.accuracyMeters !== null
                        ? ` · ±${Math.round(rescueTarget.accuracyMeters)} m`
                        : ""}
                      {rescueTarget.operatorConfirmed ? " · CONFIRMED" : " · UNCONFIRMED"}
                    </div>
                  </div>
                  <DataRow label="Workflow status" value={rescueTarget.status} tone="primary" />
                  {rescueTarget.supplyMissionId && (
                    <div className="rounded-sm border border-border bg-background/60 p-2">
                      <div className="label-xs mb-2">Simulation delivery progress</div>
                      <div className="flex flex-wrap gap-1 text-[9px] font-bold">
                        {["PENDING", "AUTHORIZED", "DISPATCHED", "DELIVERED"].map((stage) => {
                          const order = ["PENDING", "AUTHORIZED", "DISPATCHED", "DELIVERED"];
                          const reached =
                            order.indexOf(rescueTarget.status) >= order.indexOf(stage);
                          return (
                            <span
                              key={stage}
                              className={
                                reached
                                  ? "rounded-sm bg-success/15 px-1.5 py-1 text-success"
                                  : "rounded-sm bg-muted px-1.5 py-1 text-muted-foreground"
                              }
                            >
                              {stage}
                            </span>
                          );
                        })}
                      </div>
                      <div className="mt-2 text-[10px] font-bold text-warning">
                        SIMULATED DELIVERY — NO PHYSICAL HARDWARE COMMAND
                      </div>
                    </div>
                  )}
                  {rescueTarget.quantity != null && (
                    <>
                      <DataRow
                        label="Payload"
                        value={rescueTarget.payloadName ?? rescueTarget.payloadKind ?? "Supply"}
                      />
                      <DataRow label="Quantity" value={String(rescueTarget.quantity)} />
                      <DataRow
                        label="Total weight"
                        value={`${Number(rescueTarget.totalWeightKg ?? 0).toFixed(1)} kg / ${Number(rescueTarget.capacityKg ?? 10).toFixed(1)} kg`}
                        tone="success"
                      />
                    </>
                  )}
                  <DataRow
                    label="Detection confidence"
                    value={`${rescueTarget.confidence.toFixed(1)}%`}
                    tone={rescueTarget.confidence >= 90 ? "success" : "warning"}
                  />
                  <DataRow
                    label="Precise coordinates"
                    value={`${rescueTarget.lat.toFixed(7)}, ${rescueTarget.lng.toFixed(7)}`}
                    tone="primary"
                  />
                  <DataRow
                    label="Location captured"
                    value={
                      rescueTarget.locationTimestamp
                        ? new Date(rescueTarget.locationTimestamp).toLocaleString()
                        : "Not recorded"
                    }
                  />
                  <a
                    href={`https://www.google.com/maps?q=${rescueTarget.lat},${rescueTarget.lng}`}
                    target="_blank"
                    rel="noreferrer"
                    className="block text-[11px] font-semibold text-primary underline"
                  >
                    Open in Google Maps
                  </a>
                  {rescueTarget.status === "VERIFIED" && user?.role !== "observer" && (
                    <>
                      {rescueTarget.assessment && (
                        <div className="rounded-sm border border-primary/30 bg-primary/5 p-2 text-[11px]">
                          <div className="font-semibold text-foreground">
                            AI suggestion: {rescueTarget.assessment.label}
                          </div>
                          <ul className="mt-1 list-disc pl-4 text-muted-foreground">
                            {rescueTarget.assessment.reasons.map((reason) => (
                              <li key={reason}>{reason}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <label className="block text-[11px] font-semibold">
                        Required payload
                        <select
                          value={payloadKind}
                          onChange={(event) =>
                            setPayloadKind(event.target.value as RescuePayloadKind)
                          }
                          className="mt-1 w-full rounded-sm border border-border bg-background px-2 py-2 text-[12px]"
                        >
                          <option value="medicine">Medicine</option>
                          <option value="food">Food and hydration</option>
                          <option value="rescue_kit">Rescue kit</option>
                        </select>
                      </label>
                      <label className="block text-[11px] font-semibold">
                        Quantity
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={quantity}
                          onChange={(event) => setQuantity(Number(event.target.value))}
                          className="mt-1 w-full rounded-sm border border-border bg-background px-2 py-2 text-[12px]"
                        />
                      </label>
                      <div className="rounded-sm border border-border bg-background/60 p-2 text-[11px]">
                        <div>Unit weight: {unitWeights[payloadKind]} kg</div>
                        <div>Drone capacity: {capacityKg} kg</div>
                        <div
                          className={
                            totalWeightKg <= capacityKg && quantity > 0
                              ? "font-bold text-success"
                              : "font-bold text-destructive"
                          }
                        >
                          Total weight: {totalWeightKg.toFixed(1)} kg ·{" "}
                          {totalWeightKg <= capacityKg && quantity > 0
                            ? "WITHIN CAPACITY"
                            : "PAYLOAD EXCEEDS CAPACITY"}
                        </div>
                      </div>
                      <button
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
                        className="flex w-full items-center justify-center gap-2 rounded-sm border border-primary/40 bg-primary/12 py-2 text-[11px] font-bold uppercase tracking-wider text-primary disabled:opacity-50"
                      >
                        <PackagePlus className="size-4" /> Create Supply Mission
                      </button>
                      {!locationReady && (
                        <p className="text-[11px] text-warning">
                          Supply planning is blocked until the operator confirms a device location
                          with an accuracy radius of 100 metres or better.
                        </p>
                      )}
                    </>
                  )}
                  {rescueTarget.status === "PENDING" &&
                    user?.role === "commander" &&
                    needsJustification && (
                      <label className="block text-[11px] font-semibold text-warning">
                        AI confidence is {rescueTarget.confidence.toFixed(1)}% (below 90%). Why is
                        this delivery justified? This is recorded in the audit log.
                        <textarea
                          aria-label="Authorization justification"
                          value={authorizationReason}
                          onChange={(event) => setAuthorizationReason(event.target.value)}
                          placeholder="e.g. Person visibly stranded on a submerged vehicle in the drone video"
                          className="mt-1 min-h-16 w-full rounded-sm border border-border bg-background p-2 text-xs font-normal text-foreground"
                        />
                      </label>
                    )}
                  {rescueTarget.status === "PENDING" && user?.role === "commander" && (
                    <button
                      disabled={
                        workflowBusy ||
                        (needsJustification && authorizationReason.trim().length < 15)
                      }
                      onClick={() =>
                        void runWorkflow(() =>
                          authorizeRescueDelivery(
                            rescueTarget.id,
                            needsJustification ? authorizationReason.trim() : undefined,
                          ),
                        )
                      }
                      className="flex w-full items-center justify-center gap-2 rounded-sm border border-warning/50 bg-warning/12 py-2 text-[11px] font-bold uppercase tracking-wider text-warning disabled:opacity-50"
                    >
                      <Truck className="size-4" /> Authorize Simulated Delivery
                    </button>
                  )}
                  {rescueTarget.status === "AUTHORIZED" && user?.role === "commander" && (
                    <button
                      disabled={workflowBusy}
                      onClick={() =>
                        void runWorkflow(() => dispatchRescueDelivery(rescueTarget.id))
                      }
                      className="flex w-full items-center justify-center gap-2 rounded-sm border border-warning/50 bg-warning/12 py-2 text-[11px] font-bold uppercase tracking-wider text-warning disabled:opacity-50"
                    >
                      <Truck className="size-4" /> Dispatch Supply — Simulation
                    </button>
                  )}
                  {rescueTarget.status === "DISPATCHED" && user?.role === "commander" && (
                    <button
                      disabled={workflowBusy}
                      onClick={() =>
                        void runWorkflow(() => completeRescueDelivery(rescueTarget.id))
                      }
                      className="flex w-full items-center justify-center gap-2 rounded-sm border border-success/50 bg-success/12 py-2 text-[11px] font-bold uppercase tracking-wider text-success disabled:opacity-50"
                    >
                      Confirm Simulated Delivery
                    </button>
                  )}
                  {rescueTarget.status === "DELIVERED" && (
                    <>
                      <div className="rounded-sm border border-success/40 bg-success/10 p-2 text-center text-[11px] font-bold text-success">
                        SIMULATED DELIVERY CONFIRMED
                      </div>
                      <Link
                        to="/history"
                        className="flex w-full items-center justify-center gap-2 rounded-sm bg-primary py-2 text-[11px] font-bold uppercase tracking-wider text-primary-foreground hover:bg-primary/90"
                      >
                        View mission record →
                      </Link>
                    </>
                  )}
                  {workflowError && (
                    <p role="alert" className="text-[11px] text-destructive">
                      {workflowError}
                    </p>
                  )}
                </div>
              )}
              <div className="mt-4 space-y-2">
                {open.status === "CREATED" &&
                  ["operator", "commander"].includes(user?.role ?? "") && (
                    <button
                      disabled={workflowBusy}
                      onClick={() => void runAlertAction(() => alertService.acknowledge(open.id))}
                      className="w-full rounded-sm border border-primary/40 bg-primary/12 py-2 text-[12px] font-bold uppercase tracking-widest text-primary"
                    >
                      Acknowledge alert
                    </button>
                  )}
                {open.status === "ACKNOWLEDGED" && user?.role === "commander" && (
                  <button
                    disabled={workflowBusy}
                    onClick={() => void runAlertAction(() => alertService.assign(open.id, user.id))}
                    className="w-full rounded-sm border border-primary/40 bg-primary/12 py-2 text-[12px] font-bold uppercase tracking-widest text-primary"
                  >
                    Assign to me
                  </button>
                )}
                {open.status === "ASSIGNED" &&
                  ["operator", "commander"].includes(user?.role ?? "") && (
                    <button
                      disabled={workflowBusy}
                      onClick={() => void runAlertAction(() => alertService.start(open.id))}
                      className="w-full rounded-sm border border-warning/40 bg-warning/10 py-2 text-[12px] font-bold uppercase tracking-widest text-warning"
                    >
                      Start response
                    </button>
                  )}
                {open.status === "IN_PROGRESS" &&
                  ["operator", "commander"].includes(user?.role ?? "") && (
                    <>
                      <button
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
                            setWorkflowError(
                              `Mission ${mission.id} created. Open Map & Navigation to plan the route.`,
                            );
                          })
                        }
                        className="w-full rounded-sm border border-primary/40 bg-primary/10 py-2 text-[11px] font-bold uppercase text-primary"
                      >
                        Create response mission
                      </button>
                      <textarea
                        aria-label="Resolution note"
                        value={resolutionNote}
                        onChange={(event) => setResolutionNote(event.target.value)}
                        placeholder="Describe the verified resolution (minimum 10 characters)"
                        className="min-h-20 w-full rounded-sm border border-border bg-background p-2 text-xs"
                      />
                      <button
                        disabled={workflowBusy || resolutionNote.trim().length < 10}
                        onClick={() =>
                          void runAlertAction(() => alertService.resolve(open.id, resolutionNote))
                        }
                        className="w-full rounded-sm border border-success/40 bg-success/10 py-2 text-[12px] font-bold uppercase tracking-widest text-success disabled:opacity-40"
                      >
                        Resolve alert
                      </button>
                    </>
                  )}
                {user?.role === "commander" && !["RESOLVED", "CANCELLED"].includes(open.status) && (
                  <div className="space-y-2">
                    <textarea
                      aria-label="Escalation or cancellation reason"
                      value={actionReason}
                      onChange={(event) => setActionReason(event.target.value)}
                      placeholder="Operational reason (minimum 10 characters)"
                      className="min-h-16 w-full rounded-sm border border-border bg-background p-2 text-xs"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        disabled={workflowBusy || actionReason.trim().length < 10}
                        onClick={() =>
                          void runAlertAction(() => alertService.escalate(open.id, actionReason))
                        }
                        className="rounded-sm border border-destructive/40 py-2 text-[11px] font-bold uppercase text-destructive disabled:opacity-40"
                      >
                        Escalate
                      </button>
                      <button
                        disabled={workflowBusy || actionReason.trim().length < 10}
                        onClick={() =>
                          void runAlertAction(() => alertService.cancel(open.id, actionReason))
                        }
                        className="rounded-sm border border-warning/40 py-2 text-[11px] font-bold uppercase text-warning disabled:opacity-40"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
              {workflowError && (
                <p role="alert" className="mt-2 text-[11px] text-destructive">
                  {workflowError}
                </p>
              )}
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
