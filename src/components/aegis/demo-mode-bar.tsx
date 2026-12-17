import { useMission } from "@/lib/mission-store";
import { cn } from "@/lib/utils";
import { FlaskConical, Radio, RotateCcw } from "lucide-react";
import { formatDuration } from "@/lib/mission-store";
import { useAuth } from "@/lib/auth-context";
import { PresentButton } from "./presenter";

export function DemoModeBar() {
  const { demoMode, resetDemo, missionState, telemetry, progress } = useMission();
  const { user } = useAuth();

  return (
    <footer className="flex h-9 shrink-0 items-center gap-4 whitespace-nowrap border-t border-border bg-surface px-4 text-[11px]">
      <button
        disabled
        className={cn(
          "inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 font-bold uppercase tracking-[0.14em] transition-colors",
          demoMode
            ? "border-warning/50 bg-warning/12 text-warning"
            : "border-border text-muted-foreground hover:text-primary",
        )}
        aria-pressed={demoMode}
      >
        <FlaskConical className="size-3.5" />
        {demoMode ? "DEMO / SIMULATION MODE" : "LIVE MODE"}
      </button>
      {demoMode && user?.role === "commander" && (
        <button
          onClick={() => void resetDemo()}
          className="inline-flex items-center gap-1 text-muted-foreground hover:text-primary"
          title="Reset deterministic SIH demo scenario"
        >
          <RotateCcw className="size-3" /> Reset scenario
        </button>
      )}
      {demoMode && <PresentButton />}
      <span className="hidden truncate text-muted-foreground 2xl:inline">
        {demoMode
          ? "SIMULATION — not live drone data"
          : "LIVE TELEMETRY UNAVAILABLE — awaiting authenticated device link"}
      </span>

      <div className="ml-auto flex items-center gap-4">
        <span className="num text-muted-foreground">
          Flight time{" "}
          <span className="text-foreground">{formatDuration(telemetry.flightTimeSec)}</span>
        </span>
        <span className="num text-muted-foreground">
          Mission progress <span className="text-primary">{(progress * 100).toFixed(0)}%</span>
        </span>
        <div className="hidden h-1 w-32 overflow-hidden rounded-full bg-elevated xl:block">
          <div
            className="h-full bg-primary transition-all duration-1000"
            style={{ width: `${progress * 100}%` }}
          />
        </div>
        <span className="inline-flex items-center gap-1 text-success">
          <Radio className="size-3.5" /> {missionState}
        </span>
      </div>
    </footer>
  );
}
