import { Link, createFileRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ScanSearch, User } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Panel } from "@/components/aegis/primitives";
import { PersonAvatar } from "@/components/aegis/person";
import {
  KIT_ICON,
  KIT_LABEL,
  NEED_ICON,
  NEED_SHORT,
  formatElapsed,
  needLabel,
  personStatus,
  useNow,
} from "@/components/aegis/person-status";
import { PresentButton } from "@/components/aegis/presenter";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { RescueSituation } from "@/features/rescue-detection/needs-assessment";
import { useMission } from "@/lib/mission-store";
import type { RescuePayloadKind, VerifiedRescueTarget } from "@/lib/mission-types";
import type { FleetState } from "@/services/api/fleet-service";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/analytics")({
  head: () => ({
    meta: [
      { title: "Analytics — AeroGuard" },
      {
        name: "description",
        content:
          "How fast each person found by the scout drone was helped, how sure the AI was, what people needed and which kits were dropped.",
      },
      { property: "og:title", content: "Analytics — AeroGuard" },
      {
        property: "og:description",
        content: "Rescue analytics worked out from this session's real operator decisions.",
      },
    ],
  }),
  component: AnalyticsPage,
});

/** The approval rule the payload checks enforce: below this, a drop needs a written reason. */
const APPROVAL_CONFIDENCE = 90;

const STAGES = [
  { label: "Planning and approval", hint: "Confirmed → drop approved", bar: "bg-viz-stage-1" },
  { label: "Waiting to launch", hint: "Approved → courier launched", bar: "bg-viz-stage-2" },
  { label: "Courier flight", hint: "Launched → kit landed", bar: "bg-viz-stage-3" },
] as const;

const KIT_ORDER: RescuePayloadKind[] = ["rescue_kit", "medicine", "food"];
const NEED_ORDER: RescueSituation[] = ["in_water", "lying_down", "stranded", "on_dry_ground"];

/** Label | plot | value: the same columns in every chart, so bars line up with their axis. */
const ROW_GRID =
  "grid grid-cols-[var(--lbl)_minmax(0,1fr)_var(--val)] items-center gap-x-[var(--gap)]";
const CHART_VARS = "[--gap:0.75rem] [--lbl:7.5rem] [--val:4.75rem] sm:[--lbl:10rem]";
/** Places something at fraction `p` of the plot column, measured across the whole row. */
const plotX = (p: number) =>
  `calc(var(--lbl) + var(--gap) + (100% - var(--lbl) - var(--val) - 2 * var(--gap)) * ${p})`;

function parseTime(iso: string | undefined) {
  const t = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(t) ? t : undefined;
}

interface RescueRow {
  target: VerifiedRescueTarget;
  /** Milliseconds spent in each of STAGES. */
  stages: [number, number, number];
  /** Whether the rescue got as far as each stage. */
  reached: [boolean, boolean, boolean];
  total: number;
  /** The rescue is still moving, so its last stage grows until the kit lands. */
  ongoing: boolean;
}

function rescueRow(target: VerifiedRescueTarget, now: number): RescueRow {
  const start = parseTime(target.locationTimestamp) ?? now;
  const authorized = parseTime(target.authorizedAt);
  const dispatched = parseTime(target.dispatchedAt);
  const delivered = parseTime(target.deliveredAt);
  const stopped = target.status === "FAILED" || target.status === "CANCELLED";
  const end = delivered ?? (stopped ? (dispatched ?? authorized ?? start) : now);
  const span = (from: number | undefined, to: number | undefined) =>
    from === undefined || to === undefined ? 0 : Math.max(0, to - from);
  const stages: [number, number, number] = [
    span(start, authorized ?? end),
    span(authorized, dispatched ?? end),
    span(dispatched, delivered ?? end),
  ];
  return {
    target,
    stages,
    reached: [true, authorized !== undefined, dispatched !== undefined],
    total: stages[0] + stages[1] + stages[2],
    ongoing: !delivered && !stopped,
  };
}

function median(values: number[]) {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const STEP_SECONDS = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400];

/** A time axis with at most four intervals that end on a round value. */
function timeAxis(maxMs: number) {
  const maxS = Math.max(maxMs / 1000, 5);
  const step = STEP_SECONDS.find((s) => maxS / s <= 4) ?? 14400 * Math.ceil(maxS / 57600);
  const top = Math.ceil(maxS / step) * step;
  return {
    topMs: top * 1000,
    ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step),
  };
}

function tickLabel(seconds: number) {
  if (seconds === 0) return "0";
  if (seconds < 60) return `${seconds} s`;
  if (seconds % 3600 === 0) return `${seconds / 3600} h`;
  if (seconds % 60 === 0) return `${seconds / 60} min`;
  return `${(seconds / 60).toFixed(1)} min`;
}

const stageText = (row: RescueRow, i: number) =>
  row.reached[i] ? formatElapsed(row.stages[i]!) : "—";

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

function AnalyticsPage() {
  const { verifiedRescueTargets, fleet, sourceMode } = useMission();
  const now = useNow(1000);
  const rows = [...verifiedRescueTargets]
    .sort((a, b) => (parseTime(a.locationTimestamp) ?? 0) - (parseTime(b.locationTimestamp) ?? 0))
    .map((target) => rescueRow(target, now));
  const helped = rows.filter((row) => row.target.status === "DELIVERED");
  const open = rows.filter((row) => row.ongoing).length;
  const medianToHelp = median(helped.map((row) => row.total));
  const kits = helped.reduce((sum, row) => sum + (row.target.quantity ?? 1), 0);
  const kg = helped.reduce((sum, row) => sum + (row.target.totalWeightKg ?? 0), 0);

  return (
    <TooltipProvider delayDuration={120}>
      <div className="mx-auto max-w-[90rem] space-y-5">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Analytics</h1>
            <p className="mt-1 max-w-[46rem] text-sm text-muted-foreground">
              Worked out live from the rescues in this session: every number comes from what the
              scout found and what the operators did. Nothing on this page is sample data.
            </p>
          </div>
          {sourceMode === "demo" && (
            <span className="rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground">
              Simulated drones · real AI detection
            </span>
          )}
        </header>

        <section aria-label="Session totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile
            label="People found"
            value={String(rows.length)}
            detail={
              rows.length === 0
                ? "No one confirmed yet"
                : open
                  ? `${open} still ${open === 1 ? "needs" : "need"} help`
                  : "Everyone found has been helped or closed"
            }
          />
          <StatTile
            label="People helped"
            value={String(helped.length)}
            detail={
              rows.length
                ? `Kit delivered to ${helped.length} of ${rows.length}`
                : "No kit sent yet"
            }
          />
          <StatTile
            label="Median time to help"
            value={medianToHelp === undefined ? "—" : formatElapsed(medianToHelp)}
            detail="From confirming a person to their kit landing"
          />
          <StatTile
            label="Supplies dropped"
            value={kg ? `${Number(kg.toFixed(1))} kg` : "0 kg"}
            detail={kits ? `${kits} ${kits === 1 ? "kit" : "kits"} on the ground` : "No drops yet"}
          />
        </section>

        {rows.length === 0 ? (
          <Panel title="No rescues yet" bodyClassName="p-6">
            <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
              <p className="max-w-[40rem] text-sm text-muted-foreground">
                The charts fill in as soon as an operator confirms a person the AI found. Each step
                after that (approving the drop, launching the courier and the kit landing) adds to
                that person&apos;s timeline.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button asChild>
                  <Link to="/detection">
                    <ScanSearch /> Scan for people
                  </Link>
                </Button>
                {sourceMode === "demo" && <PresentButton />}
              </div>
            </div>
          </Panel>
        ) : (
          <>
            <div className="grid gap-4 xl:grid-cols-3 xl:items-start">
              <Panel
                title="Time from confirmation to help"
                className="xl:col-span-2"
                bodyClassName="p-4 pt-3"
              >
                <RescueTimeline rows={rows} />
              </Panel>
              <Panel title="How sure the AI was" bodyClassName="p-4 pt-3">
                <ConfidenceChart rows={rows} />
              </Panel>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="What people needed" bodyClassName="p-4 pt-3">
                <NeedsChart rows={rows} />
              </Panel>
              <Panel title="Kits dropped" bodyClassName="p-4 pt-3">
                <KitsChart rows={rows} />
              </Panel>
            </div>

            <RescueTable rows={rows} fleet={fleet} />
          </>
        )}

        <p className="max-w-[60rem] text-xs text-muted-foreground">
          How these numbers are made: each time is the gap between the timestamps recorded when the
          operator confirmed the person, approved the drop, launched the courier and the kit landed.
          AI confidence is the on-device YOLOv10n score at the moment the person was confirmed.
          {sourceMode === "demo" &&
            ` The drones are simulated${
              fleet?.available ? ` and flights play ${fleet.timeScale}× faster` : ""
            }, so flight times are shorter than they would be in the field.`}
        </p>
      </div>
    </TooltipProvider>
  );
}

function StatTile({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="panel px-4 py-3.5">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="mt-1.5 text-2xl font-semibold leading-none tracking-tight sm:text-3xl">
        {value}
      </div>
      <div className="mt-2 text-xs text-muted-foreground">{detail}</div>
    </div>
  );
}

/** Hairline gridlines and the zero baseline, behind the bars. */
function Gridlines({ ticks }: { ticks: number[] }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {ticks.map((p, i) => (
        <span
          key={p}
          className={cn("absolute inset-y-0 w-px", i === 0 ? "bg-viz-axis" : "bg-viz-grid")}
          style={{ left: plotX(p) }}
        />
      ))}
    </div>
  );
}

function Axis({ ticks }: { ticks: { p: number; text: string }[] }) {
  return (
    <div aria-hidden className={cn(ROW_GRID, "mt-1")}>
      <span />
      <span className="relative h-5">
        {ticks.map(({ p, text }, i) => (
          <span
            key={p}
            className={cn(
              "num absolute top-1 whitespace-nowrap text-xs text-muted-foreground",
              i === 0 ? "" : i === ticks.length - 1 ? "-translate-x-full" : "-translate-x-1/2",
            )}
            style={{ left: `${p * 100}%` }}
          >
            {text}
          </span>
        ))}
      </span>
      <span />
    </div>
  );
}

function PersonLabel({ target }: { target: VerifiedRescueTarget }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <PersonAvatar target={target} size="sm" className="max-sm:hidden" />
      <span className="min-w-0">
        <span className="num block truncate text-sm font-medium">{target.id}</span>
        <span className="block truncate text-xs text-muted-foreground">{needLabel(target)}</span>
      </span>
    </span>
  );
}

function ChartTooltip({ children, content }: { children: ReactNode; content: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent
        side="top"
        align="center"
        className="min-w-56 border border-border bg-popover px-3 py-2.5 text-sm text-popover-foreground shadow-[var(--shadow-float)]"
      >
        {content}
      </TooltipContent>
    </Tooltip>
  );
}

/** Tooltip row: the value leads, the series name follows, keyed by a short stroke. */
function TipRow({ swatch, value, label }: { swatch?: string; value: string; label: string }) {
  return (
    <div className="flex items-center gap-2 py-0.5">
      <span className={cn("h-0.5 w-3 shrink-0 rounded-full", swatch ?? "bg-transparent")} />
      <span className="num font-semibold">{value}</span>
      <span className="text-muted-foreground">{label}</span>
    </div>
  );
}

const ROW_LINK =
  "-mx-2 rounded-md px-2 py-1.5 outline-offset-0 transition-colors hover:bg-accent/60 focus-visible:bg-accent/60";

function RescueTimeline({ rows }: { rows: RescueRow[] }) {
  const { topMs, ticks } = timeAxis(Math.max(...rows.map((row) => row.total)));
  const tickPositions = ticks.map((s) => (s * 1000) / topMs);
  return (
    <figure className={CHART_VARS}>
      <figcaption className="sr-only">
        Time each person spent in each step of their rescue. The table below lists every value.
      </figcaption>
      <ul aria-label="Legend" className="mb-3 flex flex-wrap gap-x-5 gap-y-1.5">
        {STAGES.map((stage) => (
          <li key={stage.label} className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className={cn("size-3 rounded-[3px]", stage.bar)} />
            <span>
              <span className="text-foreground">{stage.label}</span> · {stage.hint}
            </span>
          </li>
        ))}
      </ul>
      <div className="relative">
        <Gridlines ticks={tickPositions} />
        <ul className="relative space-y-0.5">
          {rows.map((row) => {
            const parts = row.stages
              .map((ms, index) => ({ ms, index }))
              .filter((part) => part.ms > 0);
            const summary = STAGES.map(
              (stage, i) =>
                `${stage.label} ${row.reached[i] ? formatElapsed(row.stages[i]!) : "not reached"}`,
            ).join(", ");
            return (
              <li key={row.target.id}>
                <ChartTooltip
                  content={
                    <>
                      <div className="mb-1.5 font-medium">
                        <span className="num">{row.target.id}</span> · {needLabel(row.target)}
                      </div>
                      {STAGES.map((stage, i) => (
                        <TipRow
                          key={stage.label}
                          swatch={stage.bar}
                          value={stageText(row, i)}
                          label={row.reached[i] ? stage.label : `${stage.label} (not yet)`}
                        />
                      ))}
                      <div className="mt-1.5 border-t border-border pt-1.5">
                        <TipRow
                          value={formatElapsed(row.total)}
                          label={row.ongoing ? "so far, still in progress" : "in total"}
                        />
                      </div>
                    </>
                  }
                >
                  <Link
                    to="/alerts"
                    search={{ target: row.target.id }}
                    aria-label={`${row.target.id}, ${needLabel(row.target)}. ${summary}. Total ${formatElapsed(row.total)}${row.ongoing ? " so far" : ""}. Open this rescue.`}
                    className={cn(ROW_GRID, ROW_LINK)}
                  >
                    <PersonLabel target={row.target} />
                    <span className="relative block h-[1.125rem]">
                      <span
                        className="absolute inset-y-0 left-0 flex gap-[2px]"
                        style={{ width: `${Math.min(1, row.total / topMs) * 100}%` }}
                      >
                        {parts.map((part, i) => (
                          <span
                            key={part.index}
                            className={cn(
                              "h-full min-w-[3px]",
                              STAGES[part.index]!.bar,
                              i === parts.length - 1 && "rounded-r-[4px]",
                              i === parts.length - 1 && row.ongoing && "motion-safe:animate-pulse",
                            )}
                            style={{ flexGrow: part.ms, flexBasis: 0 }}
                          />
                        ))}
                      </span>
                    </span>
                    <span className="text-right text-sm font-medium">
                      {parts.length ? formatElapsed(row.total) : "—"}
                      <span className="block text-xs font-normal text-muted-foreground">
                        {row.ongoing
                          ? "so far"
                          : row.target.status === "DELIVERED"
                            ? "helped"
                            : "stopped"}
                      </span>
                    </span>
                  </Link>
                </ChartTooltip>
              </li>
            );
          })}
        </ul>
      </div>
      <Axis ticks={ticks.map((s, i) => ({ p: tickPositions[i]!, text: tickLabel(s) }))} />
    </figure>
  );
}

/**
 * A bullet chart: each person's AI confidence on a 0-100% track, with the 90% approval rule
 * marked on every track. The bar sits under the name so it keeps its width in a narrow column.
 */
function ConfidenceChart({ rows }: { rows: RescueRow[] }) {
  const ticks = [0, 25, 50, 75, 100];
  const below = rows.filter((row) => row.target.confidence < APPROVAL_CONFIDENCE).length;
  return (
    <figure>
      <figcaption className="text-xs text-muted-foreground">
        AI confidence when each person was confirmed.{" "}
        {below
          ? `${below} of ${rows.length} fell below ${APPROVAL_CONFIDENCE}%, so approving their drop needed a written reason.`
          : `Everyone was above ${APPROVAL_CONFIDENCE}%.`}
      </figcaption>
      <div aria-hidden className="mb-2 mt-3 flex items-center gap-2 text-xs text-muted-foreground">
        <span
          className="h-3.5 w-[1.5px]"
          style={{
            backgroundImage:
              "repeating-linear-gradient(to bottom, var(--muted-foreground) 0 4px, transparent 4px 7px)",
          }}
        />
        {APPROVAL_CONFIDENCE}%: below this, approving a drop needs a written reason
      </div>
      <ul className="space-y-1">
        {rows.map((row) => {
          const value = Math.min(100, Math.max(0, row.target.confidence));
          const low = value < APPROVAL_CONFIDENCE;
          return (
            <li key={row.target.id}>
              <ChartTooltip
                content={
                  <>
                    <div className="mb-1.5 font-medium">
                      <span className="num">{row.target.id}</span> · {needLabel(row.target)}
                    </div>
                    <TipRow
                      swatch="bg-viz-series"
                      value={`${value.toFixed(1)}%`}
                      label="AI confidence"
                    />
                    <p className="mt-1 max-w-64 text-xs text-muted-foreground">
                      {low
                        ? `Below ${APPROVAL_CONFIDENCE}%: the operator had to write a reason to approve this drop.`
                        : `At or above ${APPROVAL_CONFIDENCE}%: the drop could be approved without a written reason.`}
                    </p>
                  </>
                }
              >
                <Link
                  to="/alerts"
                  search={{ target: row.target.id }}
                  aria-label={`${row.target.id}: AI confidence ${value.toFixed(1)}%${low ? `, below ${APPROVAL_CONFIDENCE}%` : ""}. Open this rescue.`}
                  className={cn("block", ROW_LINK)}
                >
                  <span className="flex items-center justify-between gap-3">
                    <PersonLabel target={row.target} />
                    <span className="num shrink-0 text-sm font-medium">{value.toFixed(1)}%</span>
                  </span>
                  <span className="relative mt-2 block h-3 rounded-r-[4px] bg-viz-grid">
                    <span
                      className="absolute inset-y-0 left-0 rounded-r-[4px] bg-viz-series"
                      style={{ width: `${value}%` }}
                    />
                    <span aria-hidden className="absolute -inset-y-1 left-0 w-px bg-viz-axis" />
                    <span
                      aria-hidden
                      className="absolute -inset-y-1 w-[1.5px]"
                      style={{
                        left: `${APPROVAL_CONFIDENCE}%`,
                        backgroundImage:
                          "repeating-linear-gradient(to bottom, var(--muted-foreground) 0 4px, transparent 4px 7px)",
                      }}
                    />
                  </span>
                </Link>
              </ChartTooltip>
            </li>
          );
        })}
      </ul>
      <div aria-hidden className="relative mt-1 h-5">
        {ticks.map((tick, i) => (
          <span
            key={tick}
            className={cn(
              "num absolute top-1 text-xs text-muted-foreground",
              i === 0 ? "" : i === ticks.length - 1 ? "-translate-x-full" : "-translate-x-1/2",
            )}
            style={{ left: `${tick}%` }}
          >
            {tick}%
          </span>
        ))}
      </div>
    </figure>
  );
}

/** Ranked horizontal bars: one hue, a name, a bar and one number per row. */
function RankedBars({
  items,
  unit,
  empty,
}: {
  items: { key: string; icon: LucideIcon; label: string; value: number; tip: string }[];
  unit: (n: number) => string;
  empty: string;
}) {
  if (!items.length) return <p className="py-6 text-sm text-muted-foreground">{empty}</p>;
  const max = Math.max(...items.map((item) => item.value), 1);
  return (
    <ul className={cn(CHART_VARS, "space-y-1")}>
      {items.map((item) => (
        <li key={item.key}>
          <ChartTooltip
            content={
              <>
                <TipRow swatch="bg-viz-series" value={unit(item.value)} label={item.label} />
                <p className="mt-1 max-w-64 text-xs text-muted-foreground">{item.tip}</p>
              </>
            }
          >
            <div
              tabIndex={0}
              aria-label={`${item.label}: ${unit(item.value)}. ${item.tip}`}
              className={cn(ROW_GRID, "rounded-md py-1.5")}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-elevated text-muted-foreground max-sm:hidden">
                  <item.icon className="size-4" />
                </span>
                <span className="truncate text-sm">{item.label}</span>
              </span>
              <span className="relative block h-3.5">
                <span
                  className="absolute inset-y-0 left-0 rounded-r-[4px] bg-viz-series"
                  style={{ width: `${(item.value / max) * 100}%` }}
                />
                <span aria-hidden className="absolute inset-y-[-0.25rem] left-0 w-px bg-viz-axis" />
              </span>
              <span className="num text-right text-sm font-medium">{item.value}</span>
            </div>
          </ChartTooltip>
        </li>
      ))}
    </ul>
  );
}

function NeedsChart({ rows }: { rows: RescueRow[] }) {
  const groups = new Map<RescueSituation | "unknown", string[]>();
  for (const { target } of rows) {
    const key = target.assessment?.situation ?? "unknown";
    groups.set(key, [...(groups.get(key) ?? []), target.id]);
  }
  const order = [...NEED_ORDER, "unknown"] as const;
  const items = order
    .filter((key) => groups.has(key))
    .map((key) => {
      const ids = groups.get(key)!;
      return {
        key,
        icon: key === "unknown" ? User : NEED_ICON[key],
        label: key === "unknown" ? "Not assessed" : NEED_SHORT[key],
        value: ids.length,
        tip: ids.join(", "),
      };
    })
    .sort((a, b) => b.value - a.value);
  return (
    <RankedBars
      items={items}
      unit={(n) => `${n} ${n === 1 ? "person" : "people"}`}
      empty="No one confirmed yet."
    />
  );
}

function KitsChart({ rows }: { rows: RescueRow[] }) {
  const delivered = rows.filter((row) => row.target.status === "DELIVERED");
  const onTheWay = rows.filter((row) => row.target.status === "DISPATCHED").length;
  const items = KIT_ORDER.map((kind) => {
    const drops = delivered.filter((row) => row.target.payloadKind === kind);
    const count = drops.reduce((sum, row) => sum + (row.target.quantity ?? 1), 0);
    const kg = drops.reduce((sum, row) => sum + (row.target.totalWeightKg ?? 0), 0);
    return {
      key: kind,
      icon: KIT_ICON[kind],
      label: KIT_LABEL[kind],
      value: count,
      tip: `${Number(kg.toFixed(1))} kg in total, for ${drops.map((row) => row.target.id).join(", ")}`,
    };
  })
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value);
  return (
    <>
      <RankedBars
        items={items}
        unit={(n) => `${n} ${n === 1 ? "kit" : "kits"}`}
        empty="No kit has landed yet."
      />
      {onTheWay > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          {onTheWay} more {onTheWay === 1 ? "drop is" : "drops are"} on the way.
        </p>
      )}
    </>
  );
}

/** The table view: every value from the charts above, readable without hovering. */
function RescueTable({ rows, fleet }: { rows: RescueRow[]; fleet: FleetState | null }) {
  const headings: { label: string; numeric?: boolean; wide?: boolean }[] = [
    { label: "Person" },
    { label: "AI confidence", numeric: true },
    { label: "Confirmed at", numeric: true, wide: true },
    ...STAGES.map((stage) => ({ label: stage.label, numeric: true })),
    { label: "Total", numeric: true },
    { label: "Kit" },
    { label: "Where it stands" },
  ];
  const cell = "whitespace-nowrap px-3 py-2.5 first:pl-4 last:pr-4";
  return (
    <Panel title="Every rescue in this session" bodyClassName="p-0">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left align-bottom text-xs text-muted-foreground">
              {headings.map(({ label, numeric, wide }) => (
                <th
                  key={label}
                  scope="col"
                  className={cn(
                    "px-3 py-2.5 font-medium first:pl-4 last:pr-4",
                    numeric && "text-right",
                    wide && "hidden 2xl:table-cell",
                  )}
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.target.id} className="border-b border-border last:border-0">
                <th scope="row" className={cn(cell, "text-left font-normal")}>
                  <Link
                    to="/alerts"
                    search={{ target: row.target.id }}
                    className="num block font-medium text-primary underline-offset-4 hover:underline"
                  >
                    {row.target.id}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {needLabel(row.target)}
                  </span>
                </th>
                <td className={cn(cell, "num text-right")}>{row.target.confidence.toFixed(1)}%</td>
                <td className={cn(cell, "num hidden text-right 2xl:table-cell")}>
                  {clock(row.target.locationTimestamp)}
                </td>
                {STAGES.map((stage, i) => (
                  <td key={stage.label} className={cn(cell, "num text-right")}>
                    {stageText(row, i)}
                  </td>
                ))}
                <td className={cn(cell, "num text-right")}>
                  {formatElapsed(row.total)}
                  {row.ongoing ? " so far" : ""}
                </td>
                <td className={cell}>
                  {row.target.payloadKind
                    ? `${row.target.quantity ?? 1} × ${KIT_LABEL[row.target.payloadKind]}`
                    : "Not planned"}
                </td>
                <td className={cn(cell, "min-w-[10rem] whitespace-normal text-muted-foreground")}>
                  {personStatus(row.target, fleet)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
