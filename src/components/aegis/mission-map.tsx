import { useMemo, useState } from "react";
import { useMission } from "@/lib/mission-store";
import { MAP_BOUNDS, pathFrom, polygonFrom, project, zoomBounds } from "@/lib/geo";
import { Basemap } from "./basemap";
import { cn } from "@/lib/utils";
import { Crosshair, Layers, Locate, Minus, Plus, Route } from "lucide-react";
import { StatusBadge } from "./primitives";
import type { Telemetry, Waypoint } from "@/lib/mission-types";

const KIND_COLOR: Record<string, string> = {
  HOME: "var(--success)",
  WAYPOINT: "var(--primary)",
  TARGET: "var(--warning)",
  DROP: "var(--secondary)",
  RETURN: "var(--muted-foreground)",
};

export function MissionMap({
  className,
  showHeader = true,
  replayPath,
  plannedWaypoints,
  planningOnly = false,
  droneTelemetry,
}: {
  className?: string | undefined;
  showHeader?: boolean | undefined;
  replayPath?: [number, number][] | undefined;
  plannedWaypoints?: Waypoint[];
  planningOnly?: boolean;
  droneTelemetry?: Telemetry;
}) {
  const {
    telemetry: contextTelemetry,
    missionState,
    waypoints,
    geofence,
    noFlyZone,
    home,
    verifiedRescueTargets,
  } = useMission();
  const telemetry = droneTelemetry ?? contextTelemetry;
  const displayedWaypoints = plannedWaypoints ?? waypoints;
  const [zoom, setZoom] = useState(1);
  const [zoomCenter, setZoomCenter] = useState<{ lat: number; lng: number }>();
  const [showRoute, setShowRoute] = useState(true);
  const [showZones, setShowZones] = useState(true);
  const [centerMode, setCenterMode] = useState<"mission" | "rescue">("mission");
  const rescueFocus = verifiedRescueTargets.find((target) => !target.simulatedLocation);
  const baseBounds = useMemo(() => {
    if (centerMode !== "rescue" || !rescueFocus) return MAP_BOUNDS;
    const halfSpanMeters = Math.max(250, (rescueFocus.accuracyMeters ?? 50) * 3);
    const latDelta = halfSpanMeters / 111_320;
    const lngDelta = halfSpanMeters / (111_320 * Math.cos((rescueFocus.lat * Math.PI) / 180));
    return {
      minLat: rescueFocus.lat - latDelta,
      maxLat: rescueFocus.lat + latDelta,
      minLng: rescueFocus.lng - lngDelta,
      maxLng: rescueFocus.lng + lngDelta,
    };
  }, [centerMode, rescueFocus]);
  // Zoom by narrowing the bounds, so markers stay sharp and aligned with the basemap.
  const bounds = useMemo(
    () => (zoom === 1 && !zoomCenter ? baseBounds : zoomBounds(baseBounds, zoom, zoomCenter)),
    [baseBounds, zoom, zoomCenter],
  );

  const drone = project(telemetry.lat, telemetry.lng, bounds);
  const completed = useMemo(
    () =>
      pathFrom(
        displayedWaypoints.slice(0, 3).map((w) => ({ lat: w.lat, lng: w.lng })),
        bounds,
      ),
    [bounds, displayedWaypoints],
  );
  const projected = useMemo(
    () =>
      pathFrom(
        displayedWaypoints.slice(2).map((w) => ({ lat: w.lat, lng: w.lng })),
        bounds,
      ),
    [bounds, displayedWaypoints],
  );
  const replay = replayPath
    ? pathFrom(
        replayPath.map(([lat, lng]) => ({ lat, lng })),
        bounds,
      )
    : null;

  return (
    <div className={cn("panel relative overflow-hidden", className)}>
      {showHeader && (
        <header className="absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-2 border-b border-border bg-background/70 px-3 py-2 backdrop-blur-sm">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-[13px] font-semibold tracking-wide">
              {planningOnly ? "MISSION PLANNING MAP" : "LIVE MISSION MAP"}
            </h2>
            <StatusBadge
              tone={planningOnly ? "warning" : "success"}
              icon={<Locate className="size-3" />}
            >
              {planningOnly ? "NO DRONE CONNECTED" : `GPS Locked · ${telemetry.satellites} sats`}
            </StatusBadge>
          </div>
          <span className="num text-[11px] text-muted-foreground">
            {planningOnly
              ? "SIMULATED GEOFENCE VALIDATION"
              : `${telemetry.lat.toFixed(4)}° N · ${telemetry.lng.toFixed(4)}° E`}
          </span>
        </header>
      )}

      <div className="absolute inset-0 bg-surface">
        <Basemap bounds={bounds} attributionClassName="bottom-1 left-1/2 -translate-x-1/2" />
        <div className="tech-grid absolute inset-0 opacity-25" />
        <div className="absolute inset-0 bg-[radial-gradient(80%_60%_at_50%_45%,color-mix(in_oklab,var(--secondary)_10%,transparent),transparent_70%)]" />
        <svg
          viewBox="0 0 100 100"
          className="absolute inset-0 size-full"
          preserveAspectRatio="none"
        >
          {showZones && (
            <>
              <polygon
                points={polygonFrom(geofence, bounds)}
                fill="color-mix(in oklab, var(--primary) 5%, transparent)"
                stroke="var(--primary)"
                strokeWidth="0.25"
                strokeDasharray="1.6 1.2"
                vectorEffect="non-scaling-stroke"
              />
              <polygon
                points={polygonFrom(noFlyZone, bounds)}
                fill="color-mix(in oklab, var(--destructive) 12%, transparent)"
                stroke="var(--destructive)"
                strokeWidth="0.3"
                strokeDasharray="1 1"
                vectorEffect="non-scaling-stroke"
              />
            </>
          )}

          {showRoute && !replay && (
            <>
              <path
                d={completed}
                fill="none"
                stroke="var(--success)"
                strokeWidth="0.5"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d={projected}
                fill="none"
                stroke="var(--primary)"
                strokeWidth="0.5"
                strokeDasharray="2 1.5"
                vectorEffect="non-scaling-stroke"
              >
                <animate
                  attributeName="stroke-dashoffset"
                  from="7"
                  to="0"
                  dur="1.6s"
                  repeatCount="indefinite"
                />
              </path>
            </>
          )}

          {replay && (
            <path
              d={replay}
              fill="none"
              stroke="var(--primary)"
              strokeWidth="0.5"
              strokeDasharray="2 1.5"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>

        {/* markers */}
        {displayedWaypoints
          .filter((w) => w.kind !== "RETURN")
          .map((w) => {
            const p = project(w.lat, w.lng, bounds);
            return (
              <div
                key={w.id}
                className="absolute -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${p.x}%`, top: `${p.y}%` }}
              >
                <div
                  className="size-2.5 rotate-45 border"
                  style={{ borderColor: KIND_COLOR[w.kind], background: "var(--background)" }}
                />
                <span
                  className="num absolute left-4 top-1/2 -translate-y-1/2 whitespace-nowrap text-[9px] font-semibold"
                  style={{ color: KIND_COLOR[w.kind] }}
                >
                  {w.id}
                </span>
              </div>
            );
          })}

        {verifiedRescueTargets.map((target) => {
          const position = project(target.lat, target.lng, bounds);
          const locationLabel = target.locationSource.replaceAll("_", " ").toUpperCase();
          const markerColor =
            target.locationSource === "device_gps"
              ? "var(--success)"
              : target.locationSource === "operator_selected"
                ? "var(--primary)"
                : "var(--warning)";
          const accuracyDiameter =
            target.accuracyMeters === null
              ? 0
              : Math.min(
                  40,
                  (target.accuracyMeters / Math.max(250, target.accuracyMeters * 3)) * 100,
                );
          return (
            <div
              key={target.id}
              className="absolute z-[6] -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${position.x}%`, top: `${position.y}%` }}
              title={`${target.id} - ${target.status} - ${locationLabel}`}
            >
              {accuracyDiameter > 0 && (
                <div
                  className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary/60 bg-primary/10"
                  style={{
                    width: `${accuracyDiameter}vw`,
                    height: `${accuracyDiameter}vw`,
                    maxWidth: 180,
                    maxHeight: 180,
                  }}
                  title={`Accuracy radius ±${Math.round(target.accuracyMeters!)} metres`}
                />
              )}
              <div
                className="absolute -inset-3 animate-ping rounded-full border opacity-70"
                style={{ borderColor: markerColor }}
              />
              <div
                className="relative grid size-5 place-items-center rounded-full border-2 bg-background text-[9px] font-black"
                style={{
                  borderColor: markerColor,
                  color: markerColor,
                  boxShadow: `0 0 18px ${markerColor}`,
                }}
              >
                !
              </div>
              <div
                className="absolute left-7 top-1/2 min-w-max -translate-y-1/2 rounded-sm border bg-background/90 px-2 py-1 backdrop-blur-sm"
                style={{ borderColor: markerColor }}
              >
                <div className="num text-[10px] font-bold" style={{ color: markerColor }}>
                  {target.id}
                </div>
                <div className="text-[9px] uppercase text-foreground">{target.status}</div>
                <div className="text-[8px] font-semibold text-warning">
                  {locationLabel}
                  {target.accuracyMeters !== null
                    ? ` · ±${Math.round(target.accuracyMeters)} m`
                    : ""}
                </div>
                <div className="text-[8px] text-muted-foreground">
                  {target.lat.toFixed(7)}, {target.lng.toFixed(7)}
                </div>
              </div>
            </div>
          );
        })}

        {/* drone */}
        {!planningOnly && (
          <div
            className="absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-1000 ease-linear"
            style={{ left: `${drone.x}%`, top: `${drone.y}%` }}
          >
            <div className="absolute -inset-6 rounded-full border border-primary/25" />
            <div className="absolute -inset-6 overflow-hidden rounded-full">
              <div className="size-full origin-center animate-[sweep_4s_linear_infinite] bg-[conic-gradient(from_0deg,color-mix(in_oklab,var(--primary)_35%,transparent),transparent_28%)]" />
            </div>
            <div
              className="relative grid size-5 place-items-center rounded-full border border-primary bg-background text-primary shadow-[0_0_16px_-2px_var(--primary)]"
              style={{ transform: `rotate(${telemetry.heading}deg)` }}
              title={`AEGIS-D01 heading ${telemetry.heading.toFixed(0)}°`}
            >
              <svg viewBox="0 0 10 10" className="size-3">
                <polygon points="5,0 9,10 5,7.5 1,10" fill="currentColor" />
              </svg>
            </div>
          </div>
        )}

        {/* home marker */}
        {(() => {
          const p = project(home.lat, home.lng, bounds);
          return (
            <div
              className="absolute -translate-x-1/2 -translate-y-1/2 text-success"
              style={{ left: `${p.x}%`, top: `${p.y}%` }}
            >
              <div className="grid size-4 place-items-center rounded-full border border-success bg-background text-[8px] font-bold">
                H
              </div>
            </div>
          );
        })()}
      </div>

      {/* controls */}
      <div className="absolute bottom-3 right-3 z-10 flex flex-col gap-1.5">
        {[
          { icon: Plus, label: "Zoom in", act: () => setZoom((z) => Math.min(z + 0.5, 4)) },
          {
            icon: Minus,
            label: "Zoom out",
            act: () =>
              setZoom((z) => {
                const next = Math.max(z - 0.5, 1);
                if (next === 1) setZoomCenter(undefined);
                return next;
              }),
          },
          {
            icon: Crosshair,
            label: "Center on drone",
            act: () => {
              setZoomCenter({ lat: telemetry.lat, lng: telemetry.lng });
              setZoom((z) => Math.max(z, 2));
            },
          },
          ...(rescueFocus
            ? [
                {
                  icon: Locate,
                  label:
                    centerMode === "rescue" ? "Show mission area" : "Center on rescue location",
                  act: () => {
                    setCenterMode((mode) => (mode === "rescue" ? "mission" : "rescue"));
                    setZoom(1);
                    setZoomCenter(undefined);
                  },
                },
              ]
            : []),
          { icon: Route, label: "Toggle route", act: () => setShowRoute((v) => !v) },
          { icon: Layers, label: "Toggle zones", act: () => setShowZones((v) => !v) },
        ].map(({ icon: Icon, label, act }) => (
          <button
            key={label}
            onClick={act}
            aria-label={label}
            title={label}
            className="grid size-8 place-items-center rounded-sm border border-border bg-background/80 text-muted-foreground backdrop-blur-sm transition-colors hover:border-primary/40 hover:text-primary"
          >
            <Icon className="size-4" />
          </button>
        ))}
      </div>

      {/* legend */}
      <div className="absolute bottom-3 left-3 z-10 space-y-1 rounded-sm border border-border bg-background/75 px-2.5 py-2 backdrop-blur-sm">
        <div className="label-xs">Legend</div>
        {[
          ["Completed route", "var(--success)"],
          ["Projected route", "var(--primary)"],
          ["Target / drop", "var(--warning)"],
          ["Geofence", "var(--primary)"],
          ["No-fly zone", "var(--destructive)"],
          ["Verified rescue target", "var(--destructive)"],
        ].map(([label, color]) => (
          <div key={label} className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
            <span className="h-px w-4" style={{ background: color }} />
            {label}
          </div>
        ))}
      </div>

      <div className="absolute right-3 top-12 z-10">
        <StatusBadge tone={missionState === "ACTIVE" ? "primary" : "warning"} pulse>
          {missionState}
        </StatusBadge>
      </div>
    </div>
  );
}
