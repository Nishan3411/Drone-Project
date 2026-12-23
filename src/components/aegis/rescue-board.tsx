import { ArrowRight, Check } from "lucide-react";
import type { AlertItem, VerifiedRescueTarget } from "@/lib/mission-types";
import type { FleetState } from "@/services/api/fleet-service";
import { findRescueAlert, orderRescueTargets } from "@/domain/mission/rescue-workflow";
import { cn } from "@/lib/utils";
import { PersonAvatar } from "./person";
import {
  TONE_TEXT,
  formatElapsed,
  needLabel,
  personStatus,
  personTone,
  useNow,
  waitedMs,
} from "./person-status";

type ColumnKey = "respond" | "plan" | "approved" | "flying" | "helped";

const COLUMNS: { key: ColumnKey; title: string; hint: string; action?: string }[] = [
  {
    key: "respond",
    title: "Needs response",
    hint: "Acknowledge the alert and take charge",
    action: "Respond",
  },
  { key: "plan", title: "Planning", hint: "Choose the kit, then approve it", action: "Plan" },
  { key: "approved", title: "Approved", hint: "Ready for the courier", action: "Dispatch" },
  { key: "flying", title: "Courier flying", hint: "Kit in the air" },
  { key: "helped", title: "Helped", hint: "Kit delivered" },
];

/** Which column a person is in, from their supply status and their alert. */
function boardColumn(target: VerifiedRescueTarget, alert: AlertItem | undefined): ColumnKey {
  switch (target.status) {
    case "DELIVERED":
      return "helped";
    case "DISPATCHED":
      return "flying";
    case "AUTHORIZED":
      return "approved";
    case "PENDING":
    case "FAILED":
    case "CANCELLED":
      return "plan";
    default:
      return !alert || alert.status === "CREATED" ? "respond" : "plan";
  }
}

/**
 * Every person the drones found, from first alert to kit delivered, as a board with one column
 * per stage. A card moves to the next column as the rescue progresses.
 */
export function RescueBoard({
  targets,
  alerts,
  fleet,
  onOpen,
}: {
  targets: readonly VerifiedRescueTarget[];
  alerts: readonly AlertItem[];
  fleet: FleetState | null;
  onOpen: (target: VerifiedRescueTarget) => void;
}) {
  const now = useNow();
  const ordered = orderRescueTargets(targets);
  const byColumn = new Map<ColumnKey, VerifiedRescueTarget[]>(COLUMNS.map((c) => [c.key, []]));
  for (const target of ordered)
    byColumn.get(boardColumn(target, findRescueAlert(alerts, target)))!.push(target);
  // Newest help first in the last column.
  byColumn
    .get("helped")!
    .sort((a, b) => Date.parse(b.deliveredAt ?? "") - Date.parse(a.deliveredAt ?? ""));

  return (
    <div
      role="list"
      aria-label="Rescue board"
      className="grid gap-3 overflow-x-auto pb-1 md:grid-cols-5 md:[grid-template-columns:repeat(5,minmax(13rem,1fr))]"
    >
      {COLUMNS.map((column) => {
        const people = byColumn.get(column.key)!;
        return (
          <section
            key={column.key}
            role="listitem"
            aria-label={`${column.title}: ${people.length}`}
            className="flex min-h-40 flex-col rounded-xl border border-border bg-surface/60"
          >
            <header className="flex items-baseline justify-between gap-2 px-3 pb-2 pt-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold">{column.title}</h2>
                <p className="line-clamp-2 text-xs text-muted-foreground">{column.hint}</p>
              </div>
              <span
                className={cn(
                  "num grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-xs font-semibold",
                  people.length
                    ? column.key === "helped"
                      ? "bg-success/15 text-success"
                      : column.key === "flying"
                        ? "bg-warning/15 text-warning"
                        : "bg-foreground/10 text-foreground"
                    : "bg-elevated text-muted-foreground",
                )}
              >
                {people.length}
              </span>
            </header>
            <div className="flex flex-1 flex-col gap-2 px-2 pb-2">
              {people.length === 0 && (
                <p className="px-2 py-4 text-center text-xs text-muted-foreground">No one here</p>
              )}
              {people.map((target) => {
                const tone = personTone(target);
                const waited = formatElapsed(waitedMs(target, now));
                return (
                  <button
                    key={target.id}
                    type="button"
                    onClick={() => onOpen(target)}
                    className="animate-arrive group w-full rounded-lg border border-border bg-card p-3 text-left shadow-[var(--shadow-panel)] transition-colors hover:border-foreground/25"
                  >
                    <span className="flex items-start gap-3">
                      <PersonAvatar target={target} size="md" />
                      <span className="min-w-0 flex-1">
                        <span className="num block truncate text-sm font-semibold">
                          {target.id}
                        </span>
                        <span className={cn("block truncate text-xs font-medium", TONE_TEXT[tone])}>
                          {needLabel(target)}
                        </span>
                        <span className="block text-xs tabular-nums text-muted-foreground">
                          {tone === "helped" ? `Helped in ${waited}` : `Waiting ${waited}`}
                        </span>
                      </span>
                    </span>
                    <span className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2 text-xs">
                      <span className="min-w-0 truncate text-muted-foreground">
                        {personStatus(target, fleet)}
                      </span>
                      {column.action ? (
                        <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-primary">
                          {column.action}
                          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                        </span>
                      ) : column.key === "helped" ? (
                        <Check className="size-4 shrink-0 text-success" />
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
