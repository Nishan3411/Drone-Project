import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  Navigate,
  useRouterState,
} from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { MissionProvider } from "@/lib/mission-store";
import { AppSidebar } from "@/components/aegis/app-sidebar";
import { TopCommandBar } from "@/components/aegis/top-command-bar";
import { DemoModeBar } from "@/components/aegis/demo-mode-bar";
import { WorkflowRail } from "@/components/aegis/workflow-rail";
import { ConsoleWatchers } from "@/components/aegis/console-watchers";
import { PresenterProvider } from "@/components/aegis/presenter";
import { AuthProvider, useAuth } from "@/lib/auth-context";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="num text-6xl font-bold text-primary">404</h1>
        <h2 className="mt-4 font-display text-xl font-semibold">Console route not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          This mission console screen does not exist.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-sm border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-medium text-primary"
          >
            Return to Mission Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="font-display text-xl font-semibold text-foreground">
          Console module failed to load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Telemetry link interrupted. Retry the module or return to the dashboard.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="rounded-sm border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-medium text-primary"
          >
            Retry
          </button>
          <a
            href="/"
            className="rounded-sm border border-border px-4 py-2 text-sm font-medium text-foreground"
          >
            Dashboard
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "AeroGuard — Mission Control" },
      {
        name: "description",
        content:
          "Autonomous drone mission intelligence platform with edge AI detection, GPS navigation and human-in-the-loop payload control.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", type: "image/png", href: "/favicon.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <AuthGate />
      </AuthProvider>
    </QueryClientProvider>
  );
}

function AuthGate() {
  const { authenticated, ready, user } = useAuth();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  if (!ready) return <div className="min-h-screen bg-background" aria-label="Loading session" />;
  const publicRoute = pathname === "/login" || pathname === "/verify-email";
  if (!authenticated && !publicRoute) return <Navigate to="/login" />;
  if (authenticated && pathname === "/login")
    return <Navigate to={user?.role === "admin" ? "/admin" : "/dashboard"} />;
  if (publicRoute) return <Outlet />;
  if (user?.mustChangePassword)
    return pathname === "/change-password" ? <Outlet /> : <Navigate to="/change-password" />;
  if (pathname === "/change-password")
    return <Navigate to={user?.role === "admin" ? "/admin" : "/dashboard"} />;
  if (user?.role === "admin") return pathname === "/admin" ? <Outlet /> : <Navigate to="/admin" />;
  if (pathname === "/admin") return <Navigate to="/dashboard" />;
  return <AuthenticatedConsole />;
}

function AuthenticatedConsole() {
  const [collapsed, setCollapsed] = useState(false);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  // Narrow screens (phones, small projectors) get the icon-only sidebar so content has room.
  useEffect(() => {
    const narrow = window.matchMedia("(max-width: 1023px)");
    const apply = () => setCollapsed(narrow.matches);
    apply();
    narrow.addEventListener("change", apply);
    return () => narrow.removeEventListener("change", apply);
  }, []);

  const toggleFullscreen = () => {
    if (typeof document === "undefined") return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  };

  // The field responder view is a phone screen: no sidebar or console chrome.
  if (pathname === "/responder")
    return (
      <MissionProvider>
        <Outlet />
      </MissionProvider>
    );

  return (
    <MissionProvider>
      <PresenterProvider>
        <div className="flex h-screen w-full overflow-hidden bg-background">
          <AppSidebar collapsed={collapsed} onToggle={() => setCollapsed((v) => !v)} />
          <div className="flex min-w-0 flex-1 flex-col">
            <TopCommandBar onFullscreen={toggleFullscreen} />
            <WorkflowRail />
            <ConsoleWatchers />
            <main className="min-h-0 flex-1 overflow-y-auto p-4">
              {/* Required: nested routes render here. */}
              <Outlet />
            </main>
            <DemoModeBar />
          </div>
        </div>
      </PresenterProvider>
    </MissionProvider>
  );
}
