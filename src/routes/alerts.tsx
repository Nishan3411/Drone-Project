import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Panel, StatusBadge, DataRow } from "@/components/aegis/primitives";
import { severityMeta } from "@/components/aegis/alert-timeline";
import { useMission } from "@/lib/mission-store";
import type { AlertItem } from "@/lib/mission-types";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { AlertOctagon, BellRing, CheckCircle2, TriangleAlert } from "lucide-react";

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
  const { alerts, acknowledgeAlert } = useMission();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const [open, setOpen] = useState<AlertItem | null>(null);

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
        <SheetContent className="w-[420px] border-border bg-card p-5">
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
