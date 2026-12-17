import { useMission } from "@/lib/mission-store";
import { StatusBadge } from "./primitives";
import { Bell, Cpu, Expand, Lock, Radio, Satellite, Signal } from "lucide-react";
import { cn } from "@/lib/utils";
import { selectActiveAlertCount } from "@/domain/mission/selectors";
import { Link } from "@tanstack/react-router";

function Metric({
  icon,
  label,
  value,
  tone = "text-foreground",
  wideOnly = false,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  tone?: string;
  /** Secondary metrics only show on wide screens so the bar never wraps on projectors. */
  wideOnly?: boolean;
}) {
  return (
    <div
      className={cn(
        "hidden shrink-0 items-center gap-2 border-l border-border px-3 first:border-0",
        wideOnly ? "2xl:flex" : "xl:flex",
      )}
    >
      <span className="text-muted-foreground">{icon}</span>
      <div className="leading-tight">
        <div className="label-xs">{label}</div>
        <div className={cn("num text-[12px] font-semibold", tone)}>{value}</div>
      </div>
    </div>
  );
}

export function TopCommandBar({ onFullscreen }: { onFullscreen: () => void }) {
  const {
    telemetry,
    missionState,
    utcTime,
    alerts,
    demoMode,
    cloudConnected,
    connections,
    mission,
    drone,
  } = useMission();
  const activeAlerts = selectActiveAlertCount(alerts);

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-surface px-4">
      <div className="flex min-w-0 items-center gap-3">
        <div className="min-w-0 leading-tight">
          <div className="label-xs">Mission</div>
          <div className="num truncate whitespace-nowrap text-[13px] font-semibold text-foreground">
            {mission.id}
            <span className="ml-2 hidden text-[11px] font-normal text-muted-foreground 2xl:inline">
              {drone.id} · {mission.type}
            </span>
          </div>
        </div>
        <StatusBadge
          tone={missionState === "ACTIVE" ? (demoMode ? "success" : "critical") : "warning"}
          pulse={missionState === "ACTIVE"}
        >
          {missionState === "ACTIVE"
            ? demoMode
              ? "Mission Active"
              : "Live Mission"
            : missionState}
        </StatusBadge>
        {!demoMode && (
          <StatusBadge
            tone={connections.drone === "CONNECTED" ? "success" : "warning"}
            className="hidden sm:inline-flex"
          >
            {connections.drone === "CONNECTED" ? "LIVE MODE" : "LIVE TELEMETRY UNAVAILABLE"}
          </StatusBadge>
        )}
      </div>

      <div className="ml-auto flex items-center">
        <Metric
          icon={<Lock className="size-3.5" />}
          label="Connection"
          value={connections.drone === "CONNECTED" ? "SECURE" : connections.drone}
          tone={connections.drone === "CONNECTED" ? "text-success" : "text-warning"}
        />
        <Metric
          icon={<Satellite className="size-3.5" />}
          label="GPS"
          value={connections.gps === "CONNECTED" ? `${telemetry.satellites} SATS` : connections.gps}
          tone={connections.gps === "CONNECTED" ? "text-primary" : "text-warning"}
        />
        <Metric
          icon={<Cpu className="size-3.5" />}
          label="AI Engine"
          value={connections.ai === "CONNECTED" ? "ACTIVE" : connections.ai}
          tone={connections.ai === "CONNECTED" ? "text-success" : "text-warning"}
        />
        <Metric
          icon={<Signal className="size-3.5" />}
          label="Network"
          wideOnly
          value={`${telemetry.signal.toFixed(0)}%`}
          tone={telemetry.signal > 75 ? "text-success" : "text-warning"}
        />
        <Metric
          icon={<Radio className="size-3.5" />}
          label="Cloud"
          wideOnly
          value={cloudConnected ? "LINKED" : "OFFLINE"}
          tone={cloudConnected ? "text-success" : "text-warning"}
        />
        <Metric icon={null} label="UTC" value={utcTime} tone="text-primary" />

        <div className="ml-2 flex items-center gap-1.5">
          <Link
            to="/alerts"
            className="relative grid size-8 place-items-center rounded-sm border border-border text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
            aria-label={`Notifications — ${activeAlerts} active`}
          >
            <Bell className="size-4" />
            {activeAlerts > 0 && (
              <span className="num absolute -right-1 -top-1 grid size-4 place-items-center rounded-full bg-destructive text-[9px] font-bold text-destructive-foreground">
                {activeAlerts}
              </span>
            )}
          </Link>
          <button
            onClick={onFullscreen}
            className="grid size-8 place-items-center rounded-sm border border-border text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
            aria-label="Toggle fullscreen"
          >
            <Expand className="size-4" />
          </button>
        </div>
      </div>
    </header>
  );
}
