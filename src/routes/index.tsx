import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowRight, Loader2, PackageCheck, Play, ScanSearch, UserCheck } from "lucide-react";
import { DemoFootage } from "@/components/aegis/live-drone-feed";
import { DEMO_CLIP } from "@/lib/demo-footage";
import { PRESENT_AUTOSTART_KEY } from "@/lib/presenter-bus";
import { useAuth } from "@/lib/auth-context";
import { runtimeConfig } from "@/config/runtime";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "AeroGuard — AI drone flood rescue" },
      {
        name: "description",
        content:
          "A scout drone's AI finds people stranded in flood water, a human confirms each one, and a courier drone drops the right kit at their GPS position.",
      },
      { property: "og:title", content: "AeroGuard — AI drone flood rescue" },
      {
        property: "og:description",
        content: "Scout finds. Human confirms. Courier delivers.",
      },
    ],
  }),
  component: Landing,
});

const STEPS = [
  {
    icon: ScanSearch,
    title: "Scout finds",
    text: "AI on the scout drone's camera spots people in the water, works out what each one needs and fixes their GPS position.",
  },
  {
    icon: UserCheck,
    title: "Human confirms",
    text: "An operator checks every detection before anything flies. Low-confidence ones need a written reason.",
  },
  {
    icon: PackageCheck,
    title: "Courier delivers",
    text: "A second drone flies the shortest route and drops each kit from 15 m, right where the person is.",
  },
] as const;

/** First screen: what AeroGuard does, in one sentence, over the demo flood video. */
function Landing() {
  const { authenticated, user, demoLogin } = useAuth();
  const navigate = useNavigate();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string>();
  const demo = runtimeConfig.defaultDataMode === "demo";

  const startDemo = async () => {
    setStarting(true);
    setError(undefined);
    try {
      // The guided demo approves deliveries, so it runs as the demo commander.
      if (!authenticated || user?.role !== "commander") await demoLogin("commander");
      window.sessionStorage.setItem(PRESENT_AUTOSTART_KEY, "1");
      await navigate({ to: "/dashboard" });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `The demo could not start: ${cause.message}`
          : "The demo could not start. Is the API server running?",
      );
      setStarting(false);
    }
  };

  return (
    <div className="dark relative min-h-dvh overflow-hidden bg-black text-white">
      <DemoFootage className="scale-105 opacity-70" />
      <div className="absolute inset-0 bg-gradient-to-t from-black via-black/55 to-black/30" />
      <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/30 to-transparent" />

      <div className="relative flex min-h-dvh flex-col">
        <header className="flex items-center justify-between px-6 py-5 sm:px-10">
          <div className="flex items-center gap-2.5">
            <img
              src="/brand/aeroguard-icon.png"
              alt=""
              className="size-9 rounded-md object-cover"
            />
            <span className="text-lg font-bold tracking-tight">AeroGuard</span>
          </div>
          <Link
            to={authenticated ? "/dashboard" : "/login"}
            className="inline-flex h-10 items-center rounded-md border border-white/30 px-4 text-sm font-medium text-white transition-colors hover:bg-white/10"
          >
            {authenticated ? "Open mission control" : "Sign in"}
          </Link>
        </header>

        <main className="flex flex-1 flex-col justify-end px-6 pb-10 sm:px-10 lg:pb-14">
          <div className="animate-rise max-w-3xl">
            <p className="text-sm font-medium text-white/75">AI drone flood rescue</p>
            <h1 className="mt-3 text-4xl font-bold leading-[1.1] tracking-tight sm:text-5xl lg:text-6xl">
              Find people stranded in floods. Drop the right kit where they are.
            </h1>
            <p className="mt-5 max-w-2xl text-lg leading-relaxed text-white/80">
              A scout drone&apos;s AI spots people in the water, a human confirms each one, and a
              courier drone flies their kit to the exact GPS position.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              {demo ? (
                <button
                  type="button"
                  onClick={() => void startDemo()}
                  disabled={starting}
                  className="inline-flex h-12 items-center gap-2 rounded-lg bg-white px-6 text-base font-semibold text-black transition-colors hover:bg-white/90 disabled:opacity-70"
                >
                  {starting ? (
                    <Loader2 className="size-5 animate-spin" />
                  ) : (
                    <Play className="size-5 fill-current" />
                  )}
                  {starting ? "Starting…" : "Start guided demo"}
                </button>
              ) : null}
              <Link
                to={authenticated ? "/dashboard" : "/login"}
                className="inline-flex h-12 items-center gap-2 rounded-lg border border-white/35 px-6 text-base font-semibold text-white transition-colors hover:bg-white/10"
              >
                {authenticated ? "Open mission control" : "Sign in to mission control"}
                <ArrowRight className="size-5" />
              </Link>
            </div>
            {demo && (
              <p className="mt-3 text-sm text-white/70">
                About 70 seconds. The person detection is real; the flood video is AI-generated and
                the drones are simulated.
              </p>
            )}
            {error && (
              <p role="alert" className="mt-3 text-sm font-medium text-red-300">
                {error}
              </p>
            )}
          </div>

          <ol className="mt-12 grid max-w-5xl gap-3 sm:grid-cols-3">
            {STEPS.map((step, index) => (
              <li
                key={step.title}
                className="animate-rise rounded-xl border border-white/15 bg-black/45 p-4 backdrop-blur-md"
                style={{ animationDelay: `${200 + index * 120}ms` }}
              >
                <div className="flex items-center gap-2.5">
                  <span className="grid size-8 place-items-center rounded-full bg-white/15 text-sm font-semibold">
                    {index + 1}
                  </span>
                  <step.icon className="size-5 text-white/80" aria-hidden />
                  <h2 className="text-base font-semibold">{step.title}</h2>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-white/75">{step.text}</p>
              </li>
            ))}
          </ol>
        </main>

        <footer className="px-6 pb-5 text-xs text-white/60 sm:px-10">
          {DEMO_CLIP.credit} · Map data © OpenStreetMap contributors
        </footer>
      </div>
    </div>
  );
}
