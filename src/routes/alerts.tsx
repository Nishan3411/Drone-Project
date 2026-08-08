import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Panel, StatusBadge, DataRow } from "@/components/aegis/primitives";
import { severityMeta } from "@/components/aegis/alert-timeline";
import { useMission } from "@/lib/mission-store";
import type { AlertItem, RescuePayloadKind } from "@/lib/mission-types";
import { cn } from "@/lib/utils";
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
      { title: "Alert Center — AegisDrone AI" },
      {
        name: "description",
        content:
          "Incident console for detection, navigation, payload and system alerts with severity triage and operator acknowledgement.",
      },
      { property: "og:title", content: "Alert Center — AegisDrone AI" },
      {
        property: "og:description",
        content: "Triage live drone mission alerts by severity, category and status.",
      },
    ],
  }),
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
] as const;

function AlertsPage() {
  const { user } = useAuth();
  const {
    alerts,
    acknowledgeAlert,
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
  const rescueTarget = useMemo(
    () => verifiedRescueTargets.find((target) => target.id === open?.rescueTargetId),
    [open?.rescueTargetId, verifiedRescueTargets],
  );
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

  const rows = alerts.filter((a) => {
    if (filter === "All") return true;
    if (filter === "Critical") return a.severity === "CRITICAL" || a.severity === "HIGH";
    if (filter === "Warning") return a.severity === "WARNING";
    return a.category === filter;
  });

  const metrics = [
    {
      label: "Active alerts",
      value: alerts.filter((a) => a.status === "ACTIVE").length,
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
              {["Time", "Severity", "Event", "Mission", "Coordinates", "Status", "Action"].map(
                (h) => (
                  <th key={h} className="px-4 py-2 font-semibold">
                    {h}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => {
              const meta = severityMeta[a.severity];
              return (
                <tr
                  key={a.id}
                  className="border-b border-border/60 transition-colors hover:bg-elevated/50"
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
                  <td className="num px-4 py-2 text-muted-foreground">{a.mission}</td>
                  <td className="num px-4 py-2 text-muted-foreground">{a.coords}</td>
                  <td className="px-4 py-2">
                    <StatusBadge
                      tone={
                        a.status === "ACTIVE"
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
                    (user?.role === "commander" || user?.role === "admin") && (
                      <button
                        disabled={workflowBusy || rescueTarget.confidence < 90}
                        onClick={() =>
                          void runWorkflow(() => authorizeRescueDelivery(rescueTarget.id))
                        }
                        className="flex w-full items-center justify-center gap-2 rounded-sm border border-warning/50 bg-warning/12 py-2 text-[11px] font-bold uppercase tracking-wider text-warning disabled:opacity-50"
                      >
                        <Truck className="size-4" /> Authorize Simulated Delivery
                      </button>
                    )}
                  {rescueTarget.status === "AUTHORIZED" &&
                    (user?.role === "commander" || user?.role === "admin") && (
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
                  {rescueTarget.status === "DISPATCHED" &&
                    (user?.role === "commander" || user?.role === "admin") && (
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
                    <div className="rounded-sm border border-success/40 bg-success/10 p-2 text-center text-[11px] font-bold text-success">
                      SIMULATED DELIVERY CONFIRMED
                    </div>
                  )}
                  {workflowError && (
                    <p role="alert" className="text-[11px] text-destructive">
                      {workflowError}
                    </p>
                  )}
                </div>
              )}
              <button
                onClick={() => {
                  acknowledgeAlert(open.id);
                  setOpen(null);
                }}
                className="mt-4 w-full rounded-sm border border-primary/40 bg-primary/12 py-2 text-[12px] font-bold uppercase tracking-widest text-primary"
              >
                Acknowledge alert
              </button>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
