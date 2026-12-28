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
import { Menu } from "lucide-react";

import appCss from "../styles.css?url";
import { MissionProvider } from "@/lib/mission-store";
import { AppSidebar } from "@/components/aegis/app-sidebar";
import { ConsoleHeader } from "@/components/aegis/console-header";
import { ConsoleWatchers } from "@/components/aegis/console-watchers";
import { PresenterProvider } from "@/components/aegis/presenter";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import { VIEW_BOOT_SCRIPT, ViewSettingsProvider, useViewSettings } from "@/lib/view-settings";
import { cn } from "@/lib/utils";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="num text-6xl font-bold text-muted-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold">This page does not exist</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The link may be old, or the address was mistyped.
        </p>
        <div className="mt-6">
          <Link
            to="/dashboard"
            className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
          >
            Go to the dashboard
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
        <h1 className="text-xl font-semibold text-foreground">This page failed to load</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong while showing it. Try again, or go back to the dashboard.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/dashboard"
            className="inline-flex h-10 items-center rounded-md border border-border px-4 text-sm font-medium text-foreground hover:bg-accent"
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
      { title: "AeroGuard — AI drone flood rescue" },
      {
        name: "description",
        content:
          "A scout drone's AI finds people stranded in flood water, a human confirms each one, and a courier drone drops the right kit at their GPS position.",
      },
      { name: "theme-color", content: "#0b0f15" },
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
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        {/* Applies the saved theme and presentation mode before the first paint. */}
        <script dangerouslySetInnerHTML={{ __html: VIEW_BOOT_SCRIPT }} />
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
      <ViewSettingsProvider>
        <AuthProvider>
          <AuthGate />
        </AuthProvider>
      </ViewSettingsProvider>
    </QueryClientProvider>
  );
}

/**
 * The path of the page on screen. During a navigation the address already names the next page while
 * the old one is still shown, and that old page must keep the providers it was rendered with.
 */
function useShownPath() {
  return useRouterState({
    select: (state) => {
      const shown = state.matches.at(-1);
      return shown && shown.routeId !== "__root__" ? shown.pathname : state.location.pathname;
    },
  });
}

function AuthGate() {
  const { authenticated, ready, user } = useAuth();
  const pathname = useShownPath();
  // The landing page is public and has no console chrome, signed in or not.
  if (pathname === "/") return <Outlet />;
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
  const [mobileNav, setMobileNav] = useState(false);
  const { presenting } = useViewSettings();
  const pathname = useShownPath();
  // Narrow screens (phones, small projectors) get the icon-only sidebar so content has room.
  useEffect(() => {
    const narrow = window.matchMedia("(max-width: 1023px)");
    const apply = () => setCollapsed(narrow.matches);
    apply();
    narrow.addEventListener("change", apply);
    return () => narrow.removeEventListener("change", apply);
  }, []);
  useEffect(() => setMobileNav(false), [pathname]);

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

  // The dashboard and the flight view are full-bleed maps; other pages scroll with padding.
  const fullBleed = pathname === "/dashboard" || pathname === "/navigation";

  return (
    <MissionProvider>
      <PresenterProvider>
        <div className="fixed inset-0 flex overflow-hidden bg-background">
          {!presenting && (
            <div
              className={cn(
                "flex max-sm:fixed max-sm:inset-y-0 max-sm:left-0 max-sm:z-40 max-sm:transition-transform",
                !mobileNav && "max-sm:-translate-x-full",
              )}
            >
              <AppSidebar
                collapsed={collapsed && !mobileNav}
                onToggle={() => setCollapsed((v) => !v)}
              />
            </div>
          )}
          {mobileNav && (
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => setMobileNav(false)}
              className="fixed inset-0 z-30 bg-black/50 sm:hidden"
            />
          )}
          <div className="flex min-w-0 flex-1 flex-col">
            <ConsoleHeader
              onFullscreen={toggleFullscreen}
              leading={
                !presenting && (
                  <button
                    type="button"
                    onClick={() => setMobileNav(true)}
                    aria-label="Open menu"
                    className="grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground sm:hidden"
                  >
                    <Menu className="size-5" />
                  </button>
                )
              }
            />
            <ConsoleWatchers />
            <main
              className={cn(
                "min-h-0 flex-1 overflow-y-auto",
                fullBleed ? "relative lg:overflow-hidden" : "p-4 lg:p-6",
              )}
            >
              {/* Required: nested routes render here. */}
              <Outlet />
            </main>
          </div>
        </div>
      </PresenterProvider>
    </MissionProvider>
  );
}
