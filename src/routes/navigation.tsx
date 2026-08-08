import { createFileRoute } from "@tanstack/react-router";
import { MissionMap } from "@/components/aegis/mission-map";
import { Panel, DataRow, StatusBadge } from "@/components/aegis/primitives";
import { useMission } from "@/lib/mission-store";
import { selectCurrentWaypoint } from "@/domain/mission/selectors";
import { cn } from "@/lib/utils";
import {
  CircleDashed,
  Home,
  MapPin,
  Package,
  Plus,
  Ruler,
  ShieldAlert,
  Trash2,
  Target,
} from "lucide-react";

export const Route = createFileRoute("/navigation")({
  head: () => ({
    meta: [
      { title: "Map & Navigation — AegisDrone AI" },
      {
        name: "description",
        content:
          "Tactical mission planning with waypoints, geofences, restricted airspace and live drone routing.",
      },
      { property: "og:title", content: "Map & Navigation — AegisDrone AI" },
      {
        property: "og:description",
        content: "Plan waypoints, geofences and drop zones on a live tactical mission map.",
      },
    ],
  }),
  component: NavigationPage,
});

const KIND_ICON = {
  HOME: Home,
  WAYPOINT: MapPin,
  TARGET: Target,
  DROP: Package,
  RETURN: Home,
} as const;

function NavigationPage() {
  const { telemetry, waypoints, verifiedRescueTargets } = useMission();
  const current = selectCurrentWaypoint(waypoints);
  const rescueLocation = verifiedRescueTargets.find((target) => !target.simulatedLocation);

  const tool =
    "flex items-center gap-2 rounded-sm border border-border bg-elevated/50 px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary";

  return (
    <div className="space-y-3">
      <div>
        <h1 className="font-display text-[28px] font-bold leading-tight">Map & Navigation</h1>
        <p className="text-[12px] text-muted-foreground">
          {rescueLocation
            ? `Centered rescue location available · ${rescueLocation.lat.toFixed(7)}, ${rescueLocation.lng.toFixed(7)}`
            : "Mission planning and airspace management · Ahmedabad Sector 07 demo area"}
        </p>
      </div>

      <div className="grid gap-3 xl:grid-cols-[260px_1fr_260px]">
        <Panel title="MISSION ROUTE" eyebrow="6 nodes" bodyClassName="p-3 space-y-1.5">
          {waypoints.map((w, i) => {
            const Icon = KIND_ICON[w.kind];
            return (
              <div
                key={w.id + i}
                className={cn(
                  "flex items-center gap-2.5 rounded-sm border px-2.5 py-2",
                  w.status === "CURRENT"
                    ? "border-primary/40 bg-primary/8"
                    : "border-border bg-elevated/40",
                )}
              >
                <Icon
                  className={cn(
                    "size-4 shrink-0",
                    w.status === "COMPLETE"
                      ? "text-success"
                      : w.status === "CURRENT"
                        ? "text-primary"
                        : "text-muted-foreground",
                  )}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px] font-semibold">{w.name}</div>
                  <div className="num text-[10px] text-muted-foreground">
                    {w.lat.toFixed(4)}° N · {w.altitude} m
                  </div>
                </div>
                <span
                  className={cn(
                    "text-[9px] font-bold tracking-widest",
                    w.status === "COMPLETE"
                      ? "text-success"
                      : w.status === "CURRENT"
                        ? "text-primary"
                        : "text-muted-foreground",
                  )}
                >
                  {w.status[0]}
                </span>
              </div>
            );
          })}
        </Panel>

        <MissionMap className="h-[620px]" />

        <div className="grid gap-3 content-start">
          {rescueLocation && (
            <Panel title="RESCUE LOCATION" eyebrow="Device coordinates" bodyClassName="p-4">
              <DataRow
                label="Coordinates"
                value={`${rescueLocation.lat.toFixed(7)}, ${rescueLocation.lng.toFixed(7)}`}
                tone="primary"
              />
              <DataRow
                label="Accuracy"
                value={
                  rescueLocation.accuracyMeters === null
                    ? "Unknown"
                    : `±${Math.round(rescueLocation.accuracyMeters)} m`
                }
                tone={
                  rescueLocation.accuracyMeters !== null && rescueLocation.accuracyMeters <= 100
                    ? "success"
                    : "warning"
                }
              />
              <DataRow
                label="Operator confirmation"
                value={rescueLocation.operatorConfirmed ? "CONFIRMED" : "REQUIRED"}
                tone={rescueLocation.operatorConfirmed ? "success" : "warning"}
              />
              <a
                href={`https://www.google.com/maps?q=${rescueLocation.lat},${rescueLocation.lng}`}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-block text-[11px] font-semibold text-primary underline"
              >
                Open in Google Maps
              </a>
            </Panel>
          )}
          <Panel title="CURRENT LEG" eyebrow="Navigation" bodyClassName="p-4">
            <DataRow label="Current waypoint" value={current?.id ?? "—"} tone="primary" />
            <DataRow label="Distance to next" value="412 m" />
            <DataRow label="ETA" value="00:34" tone="primary" />
            <DataRow label="Target altitude" value={`${current?.altitude ?? 0} m`} />
            <DataRow label="Heading" value={`${telemetry.heading.toFixed(0)}°`} />
            <DataRow label="Ground speed" value={`${telemetry.speed.toFixed(1)} m/s`} />
            <div className="mt-3">
              <StatusBadge tone="success">Route nominal</StatusBadge>
            </div>
          </Panel>

          <Panel title="PLANNING TOOLS" eyebrow="Simulation" bodyClassName="p-3 space-y-1.5">
            <button className={tool}>
              <Plus className="size-3.5" /> Add waypoint
            </button>
            <button className={tool}>
              <Trash2 className="size-3.5" /> Remove waypoint
            </button>
            <button className={tool}>
              <Ruler className="size-3.5" /> Set altitude
            </button>
            <button className={tool}>
              <CircleDashed className="size-3.5" /> Create geofence
            </button>
            <button className={tool}>
              <ShieldAlert className="size-3.5" /> Mark restricted zone
            </button>
            <button className={tool}>
              <Home className="size-3.5" /> Return home
            </button>
            <p className="pt-1 text-[10px] text-muted-foreground">
              Planning tools are UI simulation pending flight-controller integration.
            </p>
          </Panel>
        </div>
      </div>
    </div>
  );
}
