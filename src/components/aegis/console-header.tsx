import { Link } from "@tanstack/react-router";
import { Bell, Expand, FlaskConical, Moon, Presentation, Radio, Sun } from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { useMission } from "@/lib/mission-store";
import { useViewSettings } from "@/lib/view-settings";
import { selectActiveAlertCount } from "@/domain/mission/selectors";
import { cn } from "@/lib/utils";
import { WorkflowProgress } from "./workflow-rail";
import { PresentButton } from "./presenter";

const iconButton =
  "relative grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground";

function HeaderButton({
  icon: Icon,
  label,
  onClick,
  pressed,
  className,
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  onClick: () => void;
  pressed?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      className={cn(iconButton, pressed && "bg-primary/10 text-primary", className)}
    >
      <Icon className="size-[1.125rem]" />
    </button>
  );
}

/** Says plainly whether this is a simulation or a live drone link. */
function ModeBadge() {
  const { demoMode, connections } = useMission();
  if (demoMode)
    return (
      <span
        title="Demo mode: simulated drones and an AI-generated flood video, not live drone data."
        className="hidden shrink-0 items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground md:inline-flex"
      >
        <FlaskConical className="size-3.5" /> Simulation
      </span>
    );
  const linked = connections.drone === "CONNECTED";
  return (
    <span
      className={cn(
        "hidden shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium md:inline-flex",
        linked ? "border-success/40 text-success" : "border-warning/40 text-warning",
      )}
    >
      <Radio className="size-3.5" /> {linked ? "Live drone link" : "Waiting for drone link"}
    </span>
  );
}

/** AeroGuard mark, shown in the header when the sidebar is hidden (presentation mode). */
function Brand() {
  return (
    <Link to="/dashboard" className="flex shrink-0 items-center gap-2" aria-label="AeroGuard">
      <img src="/brand/aeroguard-icon.png" alt="" className="size-8 rounded-md object-cover" />
      <span className="hidden text-base font-bold tracking-tight sm:inline">AeroGuard</span>
    </Link>
  );
}

/**
 * The one console bar: where the rescue stands and what to do next, plus view controls.
 * Replaces the old top bar, workflow rail and footer.
 */
export function ConsoleHeader({
  onFullscreen,
  leading,
}: {
  onFullscreen: () => void;
  leading?: ReactNode;
}) {
  const { alerts, demoMode } = useMission();
  const { presenting, setPresenting, theme, toggleTheme } = useViewSettings();
  const activeAlerts = selectActiveAlertCount(alerts);

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-surface px-3 sm:px-4">
      {leading}
      {presenting && <Brand />}
      <ModeBadge />
      <WorkflowProgress />
      <div className="flex shrink-0 items-center gap-1">
        {demoMode && <PresentButton className="mr-1 hidden h-9 px-3 text-sm md:inline-flex" />}
        <Link
          to="/alerts"
          className={iconButton}
          aria-label={`Rescue board, ${activeAlerts} open ${activeAlerts === 1 ? "alert" : "alerts"}`}
          title="Rescue board"
        >
          <Bell className="size-[1.125rem]" />
          {activeAlerts > 0 && (
            <span className="num absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-destructive px-1 text-xs font-semibold leading-none text-destructive-foreground">
              {activeAlerts}
            </span>
          )}
        </Link>
        <HeaderButton
          icon={theme === "dark" ? Sun : Moon}
          label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          onClick={toggleTheme}
        />
        <HeaderButton
          icon={Presentation}
          label={
            presenting ? "Leave presentation mode" : "Presentation mode: bigger text, light theme"
          }
          onClick={() => setPresenting(!presenting)}
          pressed={presenting}
          className="hidden sm:grid"
        />
        <HeaderButton
          icon={Expand}
          label="Full screen"
          onClick={onFullscreen}
          className="hidden sm:grid"
        />
      </div>
    </header>
  );
}
