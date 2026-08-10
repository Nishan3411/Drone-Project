import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Panel, DataRow, StatusBadge } from "@/components/aegis/primitives";
import { useMission } from "@/lib/mission-store";
import { selectMissionRecord } from "@/domain/mission/selectors";
import { project } from "@/lib/geo";
import { cn } from "@/lib/utils";
import { Clock, Download, Route as RouteIcon } from "lucide-react";
import { runtimeConfig } from "@/config/runtime";
import { missionService, type ApiMission } from "@/services/api/mission-service";

export const Route = createFileRoute("/history")({
  head: () => ({
    meta: [
      { title: "Mission History — AegisDrone AI" },
      {
        name: "description",
        content:
          "Archive of completed drone sorties with flight-path replay, event timelines and exportable mission reports.",
      },
      { property: "og:title", content: "Mission History — AegisDrone AI" },
      {
        property: "og:description",
        content: "Replay past autonomous drone missions with full event timelines.",
      },
    ],
  }),
  component: HistoryPage,
});

function HistoryPage() {
  const { missionHistory, rescueTimeline } = useMission();
  const [liveMissions, setLiveMissions] = useState<ApiMission[]>([]);
  useEffect(() => {
    if (runtimeConfig.defaultDataMode === "live") void missionService.list().then(setLiveMissions);
  }, []);
  const [activeId, setActiveId] = useState(missionHistory[0]!.id);
  const active = selectMissionRecord(missionHistory, activeId) ?? missionHistory[0]!;
  const pts = active.path.map(([lat, lng]) => project(lat, lng));
  const d = pts
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");

  if (runtimeConfig.defaultDataMode === "live")
    return (
      <div className="space-y-3">
        <header>
          <h1 className="font-display text-[28px] font-bold">Mission History</h1>
          <p className="text-xs text-muted-foreground">
            Authoritative MySQL mission lifecycle records
          </p>
        </header>
        <Panel
          title="LIVE MISSION RECORDS"
          eyebrow={`${liveMissions.length} records`}
          bodyClassName="overflow-x-auto"
        >
          <table className="w-full text-left text-xs">
            <thead>
              <tr>
                {[
                  "Mission",
                  "Alert",
                  "Type",
                  "Operator",
                  "Status",
                  "Created",
                  "Authorized",
                  "Started",
                  "Completed",
                ].map((label) => (
                  <th key={label} className="p-3">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {liveMissions.map((mission) => (
                <tr key={mission.id} className="border-t border-border">
                  <td className="p-3 text-primary">{mission.id}</td>
                  <td className="p-3">{mission.alertId ?? "—"}</td>
                  <td className="p-3">{mission.type}</td>
                  <td className="p-3">{mission.assignedTo ?? "Unassigned"}</td>
                  <td className="p-3">{mission.status}</td>
                  <td className="p-3">{mission.createdAt ?? "—"}</td>
                  <td className="p-3">{mission.authorizedAt ?? "—"}</td>
                  <td className="p-3">{mission.startedAt ?? "—"}</td>
                  <td className="p-3">{mission.completedAt ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
    );

  return (
    <div className="space-y-3">
      <div>
        <h1 className="font-display text-[28px] font-bold leading-tight">Mission History</h1>
        <p className="text-[12px] text-muted-foreground">
          Post-flight analysis and replay of archived autonomous sorties.
        </p>
      </div>

      <Panel
        title="MISSION ARCHIVE"
        eyebrow={`${missionHistory.length} records`}
        bodyClassName="overflow-x-auto"
      >
        <table className="w-full text-left text-[12px]">
          <thead>
            <tr className="border-b border-border text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
              {[
                "Mission",
                "Date",
                "Type",
                "Duration",
                "Distance",
                "Detections",
                "Alerts",
                "Payloads",
                "Status",
              ].map((h) => (
                <th key={h} className="px-4 py-2 font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {missionHistory.map((m) => (
              <tr
                key={m.id}
                onClick={() => setActiveId(m.id)}
                className={cn(
                  "cursor-pointer border-b border-border/60 transition-colors hover:bg-elevated/50",
                  m.id === activeId && "bg-primary/8",
                )}
              >
                <td className="num px-4 py-2 font-semibold text-primary">{m.id}</td>
                <td className="num px-4 py-2 text-muted-foreground">{m.date}</td>
                <td className="px-4 py-2">{m.type}</td>
                <td className="num px-4 py-2">{m.duration}</td>
                <td className="num px-4 py-2">{m.distanceKm} km</td>
                <td className="num px-4 py-2">{m.detections}</td>
                <td className="num px-4 py-2">{m.alerts}</td>
                <td className="num px-4 py-2">{m.payloads}</td>
                <td className="px-4 py-2">
                  <StatusBadge tone={m.status === "Completed" ? "success" : "warning"}>
                    {m.status}
                  </StatusBadge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>

      {rescueTimeline.length > 0 && (
        <Panel
          title="CURRENT RESCUE MISSION EVENTS"
          eyebrow={`${rescueTimeline.length} operator decisions`}
          bodyClassName="p-4"
        >
          <ol className="relative space-y-3 border-l border-primary/40 pl-4">
            {rescueTimeline.map((event, index) => (
              <li key={`${event.t}-${index}`} className="relative">
                <span className="absolute -left-[21px] top-1 size-2 rounded-full bg-primary" />
                <div className="num text-[10px] text-muted-foreground">{event.t}</div>
                <div className="text-[12px] font-semibold tracking-wide">{event.label}</div>
                <div className="text-[11px] text-muted-foreground">{event.detail}</div>
              </li>
            ))}
          </ol>
        </Panel>
      )}

      <div className="grid gap-3 xl:grid-cols-[1.4fr_1fr]">
        <Panel
          title="FLIGHT PATH REPLAY"
          eyebrow={active.id}
          action={<RouteIcon className="size-4 text-primary" />}
          bodyClassName="p-0"
        >
          <div className="relative h-[380px] w-full overflow-hidden">
            <svg viewBox="0 0 1000 700" className="size-full">
              <defs>
                <pattern id="hgrid" width="50" height="50" patternUnits="userSpaceOnUse">
                  <path
                    d="M50 0H0V50"
                    fill="none"
                    stroke="var(--border)"
                    strokeWidth="1"
                    opacity="0.5"
                  />
                </pattern>
              </defs>
              <rect width="1000" height="700" fill="var(--surface-sunken)" />
              <rect width="1000" height="700" fill="url(#hgrid)" />
              <path d={d} fill="none" stroke="var(--primary)" strokeWidth="3" opacity="0.85" />
              {pts.map((p, i) => (
                <g key={i}>
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r="7"
                    fill="var(--surface-sunken)"
                    stroke="var(--primary)"
                    strokeWidth="2"
                  />
                  <text
                    x={p.x + 12}
                    y={p.y + 4}
                    fill="var(--muted-foreground)"
                    fontSize="12"
                    fontFamily="var(--font-mono)"
                  >
                    P{i + 1}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        </Panel>

        <div className="grid content-start gap-3">
          <Panel
            title="MISSION REPORT"
            eyebrow={active.date}
            action={
              <button
                onClick={() =>
                  window.open(
                    `${runtimeConfig.apiBaseUrl}/missions/${active.id}/report.csv`,
                    "_blank",
                    "noopener,noreferrer",
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-sm border border-border px-2 py-0.5 text-[11px] font-semibold text-muted-foreground hover:border-primary/40 hover:text-primary"
              >
                <Download className="size-3" /> Export
              </button>
            }
            bodyClassName="p-4"
          >
            <DataRow label="Mission ID" value={active.id} tone="primary" />
            <DataRow label="Type" value={active.type} />
            <DataRow label="Duration" value={active.duration} />
            <DataRow label="Distance flown" value={`${active.distanceKm} km`} />
            <DataRow label="AI detections" value={String(active.detections)} />
            <DataRow label="Alerts raised" value={String(active.alerts)} tone="warning" />
            <DataRow label="Payloads delivered" value={String(active.payloads)} tone="success" />
            <DataRow label="Outcome" value={active.status} tone="success" />
          </Panel>

          <Panel
            title="EVENT TIMELINE"
            eyebrow="Chronological"
            action={<Clock className="size-4 text-muted-foreground" />}
            bodyClassName="p-4"
          >
            <ol className="relative space-y-3 border-l border-border pl-4">
              {active.timeline.map((e, i) => (
                <li key={i} className="relative">
                  <span className="absolute -left-[21px] top-1 size-2 rounded-full bg-primary" />
                  <div className="num text-[10px] text-muted-foreground">{e.t}</div>
                  <div className="text-[12px] font-semibold tracking-wide">{e.label}</div>
                  <div className="text-[11px] text-muted-foreground">{e.detail}</div>
                </li>
              ))}
            </ol>
          </Panel>
        </div>
      </div>
    </div>
  );
}
