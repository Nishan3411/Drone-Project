import { Link, createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import type { MissionRecord } from "@/lib/mission-types";
import { Panel, DataRow, StatusBadge } from "@/components/aegis/primitives";
import { useMission } from "@/lib/mission-store";
import { selectMissionRecord } from "@/domain/mission/selectors";
import { FlightReplay } from "@/components/aegis/flight-replay";
import { cn, humanize, sentenceCase } from "@/lib/utils";
import { Clock, Download, Route as RouteIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PersonAvatar } from "@/components/aegis/person";
import {
  TONE_TEXT,
  needLabel,
  peopleInOrder,
  personStatus,
  personTone,
} from "@/components/aegis/person-status";
import { runtimeConfig } from "@/config/runtime";
import { missionService, type ApiMission } from "@/services/api/mission-service";
import { apiDownload } from "@/services/api/api-client";

export const Route = createFileRoute("/history")({
  head: () => ({
    meta: [
      { title: "Mission history — AeroGuard" },
      {
        name: "description",
        content:
          "Archive of completed drone sorties with flight-path replay, event timelines and exportable mission reports.",
      },
      { property: "og:title", content: "Mission history — AeroGuard" },
      {
        property: "og:description",
        content: "Replay past autonomous drone missions with full event timelines.",
      },
    ],
  }),
  component: HistoryPage,
});

function HistoryPage() {
  const {
    missionHistory: archive,
    rescueTimeline,
    mission,
    telemetry,
    alerts,
    verifiedRescueTargets,
    waypoints,
    fleet,
  } = useMission();
  const people = useMemo(() => peopleInOrder(verifiedRescueTargets).all, [verifiedRescueTargets]);
  // The mission flying now is listed first, built from live state, so its report is exportable.
  const missionHistory = useMemo<MissionRecord[]>(
    () => [
      {
        id: mission.id,
        date: `${new Date().toISOString().slice(0, 10)} · now`,
        type: mission.type,
        duration: `${Math.round(telemetry.flightTimeSec / 60)} min`,
        distanceKm: Number((telemetry.distanceHome * 2).toFixed(1)),
        detections: verifiedRescueTargets.length,
        alerts: alerts.length,
        payloads: verifiedRescueTargets.filter((t) => t.status === "DELIVERED").length,
        status: "In Progress",
        timeline: rescueTimeline,
        path: waypoints.map((w) => [w.lat, w.lng] as [number, number]),
      },
      ...archive.filter((record) => record.id !== mission.id),
    ],
    [alerts.length, archive, mission, rescueTimeline, telemetry, verifiedRescueTargets, waypoints],
  );
  const [liveMissions, setLiveMissions] = useState<ApiMission[]>([]);
  useEffect(() => {
    if (runtimeConfig.defaultDataMode === "live") void missionService.list().then(setLiveMissions);
  }, []);
  const [activeId, setActiveId] = useState(missionHistory[0]!.id);
  const [exportError, setExportError] = useState<string>();
  const active = selectMissionRecord(missionHistory, activeId) ?? missionHistory[0]!;

  if (runtimeConfig.defaultDataMode === "live")
    return (
      <div className="space-y-4">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight">Mission history</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Every mission recorded by the server, with who approved it and when.
          </p>
        </header>
        <Panel
          title="Mission records"
          eyebrow={`${liveMissions.length} ${liveMissions.length === 1 ? "record" : "records"}`}
          bodyClassName="overflow-x-auto"
        >
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground">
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
                  <th key={label} scope="col" className="p-3 font-medium">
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
                  <td className="p-3">{humanize(mission.status)}</td>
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
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Mission history</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Replay each flight, read its decisions in order and export the report.
        </p>
      </div>

      {people.length > 0 && (
        <Panel title="People in this mission" eyebrow={mission.id} bodyClassName="p-4">
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {people.map((person) => (
              <li key={person.id}>
                <Link
                  to="/alerts"
                  search={{ target: person.id }}
                  className="flex items-center gap-3 rounded-lg border border-border bg-surface p-3 transition-colors hover:border-primary/40"
                >
                  <PersonAvatar target={person} size="md" />
                  <span className="min-w-0">
                    <span className="num block text-sm font-medium">{person.id}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {needLabel(person)}
                    </span>
                    <span className={cn("block truncate text-xs", TONE_TEXT[personTone(person)])}>
                      {personStatus(person, fleet)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel
        title="Missions"
        eyebrow={`${missionHistory.length} records · older ones are illustrative samples`}
        bodyClassName="overflow-x-auto"
      >
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-border text-xs text-muted-foreground">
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
                <th key={h} scope="col" className="px-4 py-2.5 font-medium">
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
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setActiveId(m.id);
                  }
                }}
                tabIndex={0}
                aria-selected={m.id === activeId}
                className={cn(
                  "cursor-pointer border-b border-border/60 transition-colors hover:bg-elevated/50",
                  m.id === activeId && "bg-primary/8",
                )}
              >
                <td className="whitespace-nowrap px-4 py-2.5">
                  <span className="num font-medium text-primary">{m.id}</span>
                  {m.id !== mission.id && (
                    <span className="ml-2 rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
                      Sample
                    </span>
                  )}
                </td>
                <td className="num whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                  {m.date}
                </td>
                <td className="px-4 py-2.5">{m.type}</td>
                <td className="num px-4 py-2.5">{m.duration}</td>
                <td className="num px-4 py-2.5">{m.distanceKm} km</td>
                <td className="num px-4 py-2.5">{m.detections}</td>
                <td className="num px-4 py-2.5">{m.alerts}</td>
                <td className="num px-4 py-2.5">{m.payloads}</td>
                <td className="px-4 py-2.5">
                  <StatusBadge
                    tone={
                      m.status === "Completed"
                        ? "success"
                        : m.status === "In Progress"
                          ? "primary"
                          : "warning"
                    }
                  >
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
          title="Decisions in the current mission"
          eyebrow={`${rescueTimeline.length} recorded ${rescueTimeline.length === 1 ? "step" : "steps"}`}
          bodyClassName="p-4"
        >
          <ol className="relative space-y-3 border-l border-primary/40 pl-4">
            {rescueTimeline.map((event, index) => (
              <li key={`${event.t}-${index}`} className="relative">
                <span className="absolute -left-[21px] top-1 size-2 rounded-full bg-primary" />
                <div className="num text-xs text-muted-foreground">{event.t}</div>
                <div className="text-sm font-medium">{sentenceCase(event.label)}</div>
                <div className="text-sm text-muted-foreground">{event.detail}</div>
              </li>
            ))}
          </ol>
        </Panel>
      )}

      <div className="grid gap-3 xl:grid-cols-[1.4fr_1fr]">
        <Panel
          title="Flight path replay"
          eyebrow={active.id}
          action={<RouteIcon className="size-4 text-primary" />}
          bodyClassName="p-0"
        >
          <div className="relative h-[380px] w-full overflow-hidden">
            <FlightReplay path={active.path} events={active.timeline} recordId={active.id} />
          </div>
        </Panel>

        <div className="grid content-start gap-3">
          <Panel
            title="Mission report"
            eyebrow={active.date}
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  void apiDownload(
                    `/missions/${encodeURIComponent(active.id)}/report.csv`,
                    `${active.id}-report.csv`,
                  ).catch(() => setExportError("Report export failed. Please try again."))
                }
              >
                <Download /> Export CSV
              </Button>
            }
            bodyClassName="p-4"
          >
            {exportError && (
              <p role="alert" className="mb-2 text-sm text-destructive">
                {exportError}
              </p>
            )}
            <DataRow label="Mission ID" value={active.id} tone="primary" />
            <DataRow label="Type" value={active.type} />
            <DataRow label="Duration" value={active.duration} />
            <DataRow label="Distance flown" value={`${active.distanceKm} km`} />
            <DataRow label="People found" value={String(active.detections)} />
            <DataRow label="Alerts raised" value={String(active.alerts)} tone="warning" />
            <DataRow label="Kits delivered" value={String(active.payloads)} tone="success" />
            <DataRow
              label="Outcome"
              value={active.status}
              tone={
                active.status === "Completed"
                  ? "success"
                  : active.status === "In Progress"
                    ? "primary"
                    : "warning"
              }
            />
          </Panel>

          <Panel
            title="Event timeline"
            eyebrow="In order"
            action={<Clock className="size-4 text-muted-foreground" />}
            bodyClassName="p-4"
          >
            <ol className="relative space-y-3 border-l border-border pl-4">
              {active.timeline.map((e, i) => (
                <li key={i} className="relative">
                  <span className="absolute -left-[21px] top-1 size-2 rounded-full bg-primary" />
                  <div className="num text-xs text-muted-foreground">{e.t}</div>
                  <div className="text-sm font-medium">{sentenceCase(e.label)}</div>
                  <div className="text-sm text-muted-foreground">{e.detail}</div>
                </li>
              ))}
            </ol>
          </Panel>
        </div>
      </div>
    </div>
  );
}
