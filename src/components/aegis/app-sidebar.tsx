import { Link, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  BarChart3,
  BellRing,
  ChevronLeft,
  Crosshair,
  History,
  LayoutDashboard,
  Map,
  Package,
  Settings,
  ShieldCheck,
  LogOut,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth-context";

const NAV = [
  { n: "01", to: "/", label: "Mission Dashboard", icon: LayoutDashboard },
  { n: "02", to: "/detection", label: "Rescue Detection", icon: Crosshair },
  { n: "03", to: "/navigation", label: "Map & Navigation", icon: Map },
  { n: "04", to: "/payload", label: "Payload Control", icon: Package },
  { n: "05", to: "/alerts", label: "Alert Center", icon: BellRing },
  { n: "06", to: "/history", label: "Mission History", icon: History },
  { n: "07", to: "/analytics", label: "Analytics", icon: BarChart3 },
  { n: "08", to: "/settings", label: "Settings", icon: Settings },
] as const;

export function AppSidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { user, logout } = useAuth();

  return (
    <aside
      className={cn(
        "flex shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-300",
        collapsed ? "w-[68px]" : "w-[240px]",
      )}
    >
      <div className="flex h-14 items-center gap-2.5 border-b border-sidebar-border px-4">
        <div className="relative grid size-8 shrink-0 place-items-center rounded-sm border border-primary/40 bg-primary/10">
          <ShieldCheck className="size-4 text-primary" />
        </div>
        {!collapsed && (
          <div className="min-w-0">
            <div className="truncate font-display text-[14px] font-bold tracking-tight">
              AegisDrone AI
            </div>
            <div className="truncate text-[10px] tracking-[0.08em] text-muted-foreground">
              Autonomous Mission Intelligence
            </div>
          </div>
        )}
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto p-2">
        {NAV.filter((item) => item.to !== "/settings" || user?.role === "admin").map((item) => {
          const active = item.to === "/" ? pathname === "/" : pathname.startsWith(item.to);
          return (
            <Link
              key={item.to}
              to={item.to}
              title={item.label}
              className={cn(
                "group relative flex items-center gap-2.5 rounded-sm px-2.5 py-2 text-[13px] font-medium transition-colors",
                active
                  ? "bg-primary/10 text-primary"
                  : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
              )}
            >
              <span
                className={cn(
                  "absolute inset-y-1 left-0 w-0.5 rounded-full bg-primary transition-opacity",
                  active ? "opacity-100" : "opacity-0",
                )}
              />
              <item.icon className="size-4 shrink-0" />
              {!collapsed && (
                <>
                  <span className="num text-[10px] text-muted-foreground/70">{item.n}</span>
                  <span className="truncate">{item.label}</span>
                </>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="space-y-2 border-t border-sidebar-border p-3">
        {!collapsed && (
          <div className="rounded-sm border border-border bg-elevated/60 px-2.5 py-2">
            <div className="label-xs">System Status</div>
            <div className="mt-1 flex items-center gap-1.5 text-[12px] font-semibold text-success">
              <Activity className="size-3.5" />
              All Systems Operational
            </div>
          </div>
        )}
        <div className="flex items-center gap-2.5 px-1">
          <div className="grid size-8 shrink-0 place-items-center rounded-full border border-border bg-elevated num text-[11px] font-semibold text-primary">
            RD
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <div className="truncate text-[12px] font-semibold">
                {user?.displayName ?? "Authenticated user"}
              </div>
              <div className="truncate text-[10px] text-muted-foreground">
                {user?.role.toUpperCase()} · {user?.id}
              </div>
            </div>
          )}
        </div>
        <button
          onClick={() => void logout()}
          className="flex w-full items-center justify-center gap-1.5 rounded-sm border border-destructive/35 py-1.5 text-[11px] font-semibold text-destructive"
        >
          <LogOut className="size-3.5" /> {!collapsed && "Logout"}
        </button>
        <button
          onClick={onToggle}
          className="flex w-full items-center justify-center gap-1.5 rounded-sm border border-border py-1.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          <ChevronLeft className={cn("size-3.5 transition-transform", collapsed && "rotate-180")} />
          {!collapsed && "Collapse"}
        </button>
      </div>
    </aside>
  );
}
