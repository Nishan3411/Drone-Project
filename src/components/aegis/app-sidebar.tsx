import { Link, useRouterState } from "@tanstack/react-router";
import {
  BarChart3,
  ChevronLeft,
  Drone,
  FlaskConical,
  History,
  SquareKanban,
  LayoutDashboard,
  LogOut,
  Map,
  Radio,
  RotateCcw,
  ScanSearch,
  Settings,
  Smartphone,
} from "lucide-react";
import { cn, humanize, initials } from "@/lib/utils";
import { useAuth } from "@/lib/auth-context";
import { useMission } from "@/lib/mission-store";

const NAV = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/drones", label: "Drones", icon: Drone },
  { to: "/detection", label: "AI detection", icon: ScanSearch },
  { to: "/alerts", label: "Rescue board", icon: SquareKanban },
  { to: "/navigation", label: "Map & missions", icon: Map },
  { to: "/history", label: "History", icon: History },
  { to: "/analytics", label: "Analytics", icon: BarChart3 },
  { to: "/responder", label: "Responder phone", icon: Smartphone },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

/** Honest status: demo means simulated drones; live shows the real drone link. */
function ModeCard() {
  const { demoMode, resetDemo, connections } = useMission();
  const { user } = useAuth();
  if (demoMode)
    return (
      <div className="rounded-lg border border-border bg-elevated/50 p-3">
        <div className="flex items-center gap-1.5 text-sm font-semibold">
          <FlaskConical className="size-4 text-muted-foreground" /> Demo mode
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Simulated drones and an AI-generated flood video. The person detection is real.
        </p>
        {user?.role === "commander" && (
          <button
            type="button"
            onClick={() => void resetDemo()}
            className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
          >
            <RotateCcw className="size-3.5" /> Reset scenario
          </button>
        )}
      </div>
    );
  const linked = connections.drone === "CONNECTED";
  return (
    <div className="rounded-lg border border-border bg-elevated/50 p-3">
      <div
        className={cn(
          "flex items-center gap-1.5 text-sm font-semibold",
          linked ? "text-success" : "text-warning",
        )}
      >
        <Radio className="size-4" /> {linked ? "Live drone link" : "No drone link"}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {linked
          ? "Telemetry is coming from an authenticated drone."
          : "Waiting for an authenticated drone to connect."}
      </p>
    </div>
  );
}

export function AppSidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { user, logout } = useAuth();

  return (
    <aside
      className={cn(
        "flex shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-300",
        collapsed ? "w-[4.25rem]" : "w-[14.5rem]",
      )}
    >
      <Link
        to="/"
        className="flex h-14 shrink-0 items-center gap-2.5 border-b border-sidebar-border px-4"
        title="AeroGuard home"
      >
        <img
          src="/brand/aeroguard-icon.png"
          alt="AeroGuard drone logo"
          className="size-9 shrink-0 rounded-md object-cover"
        />
        {!collapsed && (
          <div className="min-w-0 leading-tight">
            <div className="truncate text-base font-bold tracking-tight">AeroGuard</div>
            <div className="truncate text-xs text-muted-foreground">Flood rescue control</div>
          </div>
        )}
      </Link>

      <nav className="flex-1 space-y-0.5 overflow-y-auto p-2" aria-label="Pages">
        {NAV.map((item) => {
          const active = pathname.startsWith(item.to);
          return (
            <Link
              key={item.to}
              to={item.to}
              title={collapsed ? item.label : undefined}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex h-10 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors",
                active
                  ? "bg-primary/10 text-primary"
                  : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
                collapsed && "justify-center px-0",
              )}
            >
              <item.icon className="size-[1.125rem] shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </Link>
          );
        })}
      </nav>

      <div className="space-y-3 border-t border-sidebar-border p-3">
        {!collapsed && <ModeCard />}
        <div className={cn("flex items-center gap-2.5", collapsed && "justify-center")}>
          <div
            className="grid size-9 shrink-0 place-items-center rounded-full bg-elevated text-xs font-semibold text-foreground"
            aria-hidden
          >
            {initials(user?.displayName)}
          </div>
          {!collapsed && (
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-sm font-semibold">
                {user?.displayName ?? "Signed-in user"}
              </div>
              <div className="truncate text-xs text-muted-foreground">
                {user ? humanize(user.role.toUpperCase()) : ""}
              </div>
            </div>
          )}
        </div>
        <div className={cn("flex gap-1.5", collapsed && "flex-col")}>
          <button
            type="button"
            onClick={() => void logout()}
            className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-md border border-border text-xs font-medium text-muted-foreground transition-colors hover:border-destructive/50 hover:text-destructive"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="size-4" /> {!collapsed && "Sign out"}
          </button>
          <button
            type="button"
            onClick={onToggle}
            className="grid h-9 w-9 shrink-0 place-items-center self-center rounded-md border border-border text-muted-foreground transition-colors hover:text-foreground"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <ChevronLeft className={cn("size-4 transition-transform", collapsed && "rotate-180")} />
          </button>
        </div>
      </div>
    </aside>
  );
}
