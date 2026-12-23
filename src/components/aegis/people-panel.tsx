import { Link } from "@tanstack/react-router";
import { ChevronRight, Radar, ScanSearch, Smartphone } from "lucide-react";
import { useMission } from "@/lib/mission-store";
import { cn } from "@/lib/utils";
import { PresentButton } from "./presenter";
import { PersonAvatar } from "./person";
import {
  TONE_TEXT,
  formatElapsed,
  needLabel,
  peopleInOrder,
  personStatus,
  personTone,
  useNow,
  waitedMs,
} from "./person-status";

/** The dashboard's list of people the drones found, with their photo, need and status. */
export function PeoplePanel({ className }: { className?: string }) {
  const { verifiedRescueTargets, fleet, demoMode } = useMission();
  const now = useNow();
  const { open, helped, all } = peopleInOrder(verifiedRescueTargets);

  return (
    <section
      aria-label="People who need help"
      className={cn("glass flex min-h-0 flex-col overflow-hidden", className)}
    >
      <header className="flex items-start justify-between gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold leading-tight">People who need help</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {all.length === 0
              ? "No one found yet"
              : [
                  `${all.length} found`,
                  open.length ? `${open.length} waiting` : "",
                  helped.length ? `${helped.length} helped` : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
          </p>
        </div>
        <Link
          to="/responder"
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          title="What a rescue team sees on their phone"
        >
          <Smartphone className="size-3.5" /> Phone view
        </Link>
      </header>

      {all.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-5 py-8 text-center">
          <div className="relative mb-4 grid size-14 place-items-center rounded-full bg-elevated text-muted-foreground">
            <Radar className="size-7" />
            <span className="absolute inset-0 animate-ping rounded-full border border-muted-foreground/30" />
          </div>
          <h3 className="text-base font-semibold">The scout is searching</h3>
          <p className="mt-1 max-w-64 text-sm text-muted-foreground">
            Scan its video with AI to find people stranded in the flood.
          </p>
          <div className="mt-4 flex w-full max-w-64 flex-col gap-2">
            <Link
              to="/detection"
              className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
            >
              <ScanSearch className="size-4" /> Scan for people
            </Link>
            {demoMode && <PresentButton className="h-10 px-4 text-sm" />}
          </div>
        </div>
      ) : (
        <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
          {all.map((target) => {
            const tone = personTone(target);
            const waited = formatElapsed(waitedMs(target, now));
            return (
              <li key={target.id} className="animate-arrive">
                <Link
                  to="/alerts"
                  search={{ target: target.id }}
                  className="group flex items-center gap-3 rounded-lg px-2.5 py-2 transition-colors hover:bg-accent"
                >
                  <PersonAvatar target={target} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="num truncate text-sm font-semibold">{target.id}</span>
                      <span className="shrink-0 whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                        {tone === "helped" ? `helped in ${waited}` : `waiting ${waited}`}
                      </span>
                    </span>
                    <span className={cn("block truncate text-xs font-medium", TONE_TEXT[tone])}>
                      {needLabel(target)}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {personStatus(target, fleet)}
                    </span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
