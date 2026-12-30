import { Fragment, useId, useMemo, type ReactNode } from "react";
import { Check } from "lucide-react";
import { bearingDegrees, distanceMeters } from "@/lib/geo";
import { cn } from "@/lib/utils";
import { routeProgress, waypointLabels } from "@/domain/telemetry/flight-route";
import { formatEta } from "@/services/api/fleet-service";
import type { Telemetry, Waypoint } from "@/lib/mission-types";

export interface FlightState {
  /** In plain words: "Flying", "Returning home". */
  label: string;
  /** The autopilot is flying the route. */
  auto: boolean;
  /** The operator has the sticks. */
  manual: boolean;
  returning: boolean;
  /** During a whole-area search. */
  search?:
    | {
        phase: string;
        /** Where it left the lanes; progress counts from there. */
        resumeAt: { lat: number; lng: number } | null;
        /** The place it is flying to instead of the next lane. */
        detour: { label: string; to: { lat: number; lng: number } } | null;
      }
    | undefined;
}

const COMPASS_POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const compassPoint = (degrees: number) => COMPASS_POINTS[Math.round(degrees / 45) % 8]!;
const formatDistance = (meters: number) =>
  meters >= 1000 ? `${(meters / 1000).toFixed(2)} km` : `${Math.round(meters)} m`;

/** Everything the panels show, worked out from the drone's position and its route. */
function useFlightFigures(scout: Telemetry, route: Waypoint[], search: FlightState["search"]) {
  return useMemo(() => {
    const marked = route.findIndex((w) => w.status === "CURRENT");
    const leg = marked >= 0 ? marked : route.findIndex((w) => w.status === "PENDING");
    const next = route[leg];
    const progress = routeProgress(route, leg < 0 ? route.length : leg, search?.resumeAt ?? scout);
    const eta = (meters: number) =>
      scout.speed > 0.5 ? formatEta(Math.round(meters / scout.speed)) : "—";
    const labels = search ? route.map((w) => w.name) : waypointLabels(route);
    const target = search?.detour?.to ?? next;
    const toNext = target ? distanceMeters(scout, target) : 0;
    return {
      leg,
      next: target,
      nextLabel: search?.detour?.label ?? (next ? labels[leg]! : "—"),
      landing: next?.kind === "RETURN",
      labels,
      progress,
      toNext,
      bearing: target ? bearingDegrees(scout, target) : 0,
      etaNext: target ? eta(toNext) : "—",
      etaReturn: next ? eta(progress.remainingM) : "—",
    };
  }, [route, scout, search]);
}

/** Instruments and mission panels laid over the flight map. */
export function FlightHud({
  scout,
  route,
  state,
  planning,
}: {
  scout: Telemetry;
  route: Waypoint[];
  state: FlightState;
  /** The planner covers the left side, so what would sit under it is left out. */
  planning: boolean;
}) {
  const figures = useFlightFigures(scout, route, state.search);
  const { next, labels, leg, progress } = figures;
  const phase = state.search
    ? state.search.phase
    : state.returning
      ? "Return to base"
      : !next
        ? "No route"
        : figures.landing
          ? scout.altitude < 15
            ? "Landing"
            : "Flying home"
          : leg === 1 && scout.altitude < 60
            ? "Climbing out"
            : "Searching";

  return (
    <div className="pointer-events-none flex flex-col gap-3 lg:absolute lg:inset-x-3 lg:bottom-3 lg:z-10">
      <div className="flex items-end justify-between gap-3">
        <div className={cn("shrink-0", planning && "lg:invisible")}>
          <AttitudeIndicator roll={scout.roll ?? 0} pitch={scout.pitch ?? 0} />
        </div>
        {route.length > 1 && !planning && !state.search && (
          <WaypointStepper route={route} labels={labels} />
        )}
        <CompassRose heading={scout.heading} />
      </div>

      <div className="pointer-events-auto grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1.4fr)]">
        <HudPanel title="Mission status">
          <div className="flex items-center gap-3">
            <ProgressRing value={progress.fraction} />
            <dl className="grid min-w-0 flex-1 gap-1">
              <Figure label="State" value={state.label} />
              <Figure label="Phase" value={phase} />
              <Figure label="Next waypoint" value={figures.nextLabel} />
              <Figure label="Home in" value={figures.etaReturn} />
              <Figure label="Home distance" value={formatDistance(scout.distanceHome * 1000)} />
            </dl>
          </div>
        </HudPanel>

        <HudPanel title="Flight mode">
          <dl className="grid gap-1">
            <Figure
              label="Manual override"
              value={state.manual ? "Active" : "Inactive"}
              warn={state.manual}
            />
            <Figure label="Control" value={state.manual ? "Operator" : "Autopilot"} />
          </dl>
          <ul className="mt-3 grid grid-cols-5 gap-1.5">
            <ModeLight label="NAV" title="Following the route" on={state.auto} />
            <ModeLight label="ALT" title="Holding the planned height" on={!state.manual} />
            <ModeLight label="SPD" title="Holding cruise speed" on={state.auto} />
            <ModeLight label="HDG" title="Holding heading" on={!state.manual} />
            <ModeLight label="RTL" title="Returning to launch" on={state.returning} warn />
          </ul>
        </HudPanel>

        <HudPanel title="Navigation" className="md:col-span-2 xl:col-span-1">
          <div className="flex gap-5">
            <dl className="grid w-40 shrink-0 content-start gap-1">
              <Figure label="Distance" value={next ? formatDistance(figures.toNext) : "—"} />
              <Figure
                label="Bearing"
                value={
                  next
                    ? `${String(Math.round(figures.bearing) % 360).padStart(3, "0")}° ${compassPoint(figures.bearing)}`
                    : "—"
                }
              />
              <Figure label="Arrives in" value={figures.etaNext} />
              <Figure label="Height" value={`${Math.round(scout.altitude)} m`} />
              <Figure label="Speed" value={`${scout.speed.toFixed(1)} m/s`} />
            </dl>
            {route.length > 1 && (
              <AltitudeProfile
                route={route}
                labels={labels}
                markers={progress.markers}
                total={progress.totalM}
                flown={progress.flownM}
                altitude={scout.altitude}
              />
            )}
          </div>
        </HudPanel>
      </div>
    </div>
  );
}

function HudPanel({
  title,
  className,
  children,
}: {
  title: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("glass min-w-0 px-4 py-3", className)}>
      <h2 className="mb-2 text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Figure({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-xs">
      <dt className="truncate text-muted-foreground">{label}</dt>
      <dd className={cn("num whitespace-nowrap font-semibold", warn && "text-warning")}>{value}</dd>
    </div>
  );
}

function ModeLight({
  label,
  title,
  on,
  warn,
}: {
  label: string;
  title: string;
  on: boolean;
  warn?: boolean;
}) {
  return (
    <li
      title={`${title}: ${on ? "on" : "off"}`}
      className={cn(
        "flex flex-col items-center gap-1 rounded-md border border-border py-1.5 text-xs font-semibold",
        on ? "text-foreground" : "text-muted-foreground",
      )}
    >
      <span
        className={cn(
          "size-2 rounded-full",
          !on ? "bg-muted-foreground/30" : warn ? "bg-warning" : "bg-success",
        )}
        aria-hidden
      />
      {label}
      <span className="sr-only">{on ? "on" : "off"}</span>
    </li>
  );
}

function ProgressRing({ value }: { value: number }) {
  const length = 2 * Math.PI * 42;
  const percent = Math.round(value * 100);
  return (
    <div
      role="img"
      aria-label={`${percent}% of the route flown`}
      className="relative size-20 shrink-0 2xl:size-24"
    >
      <svg viewBox="0 0 100 100" className="size-full -rotate-90">
        <circle cx="50" cy="50" r="42" fill="none" stroke="var(--elevated)" strokeWidth="8" />
        <circle
          cx="50"
          cy="50"
          r="42"
          fill="none"
          stroke="var(--primary)"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={length}
          strokeDashoffset={length * (1 - value)}
          className="transition-[stroke-dashoffset] duration-1000 ease-linear"
        />
      </svg>
      <div className="absolute inset-0 grid place-content-center text-center">
        <span className="num text-lg font-bold">{percent}%</span>
        <span className="text-[0.6875rem] text-muted-foreground">of route</span>
      </div>
    </div>
  );
}

function WaypointStepper({ route, labels }: { route: Waypoint[]; labels: string[] }) {
  return (
    <ol className="glass hidden items-start px-5 py-2.5 md:flex" aria-label="Search route">
      {route.map((point, index) => (
        <Fragment key={point.id}>
          {index > 0 && (
            <li
              aria-hidden
              className={cn(
                "mt-2 h-0.5 w-6 rounded-full xl:w-10",
                point.status === "PENDING" ? "bg-border" : "bg-primary",
              )}
            />
          )}
          <li
            aria-current={point.status === "CURRENT" ? "step" : undefined}
            className="flex w-14 flex-col items-center gap-1 text-xs"
          >
            <span
              className={cn(
                "grid size-[1.125rem] place-items-center rounded-full border-2",
                point.status === "COMPLETE"
                  ? "border-primary bg-primary text-primary-foreground"
                  : point.status === "CURRENT"
                    ? "border-primary"
                    : "border-muted-foreground/50",
              )}
            >
              {point.status === "COMPLETE" && <Check className="size-3" strokeWidth={3} />}
              {point.status === "CURRENT" && <span className="size-2 rounded-full bg-primary" />}
            </span>
            <span
              className={cn(
                "font-medium",
                point.status === "CURRENT" ? "text-primary" : "text-muted-foreground",
              )}
            >
              {labels[index]}
            </span>
          </li>
        </Fragment>
      ))}
    </ol>
  );
}

const signed = (degrees: number) => `${degrees > 0 ? "+" : ""}${Math.round(degrees)}°`;

/** Artificial horizon: how the drone is tilted, as if looking out of its nose. */
function AttitudeIndicator({ roll, pitch }: { roll: number; pitch: number }) {
  const clip = useId();
  const pxPerDegree = 1.3;
  return (
    <div
      role="img"
      aria-label={`Attitude: bank ${signed(roll)}, nose ${signed(pitch)}`}
      className="glass size-28 rounded-full p-1.5"
    >
      <svg viewBox="-50 -50 100 100" className="size-full">
        <clipPath id={clip}>
          <circle r="48" />
        </clipPath>
        <g clipPath={`url(#${clip})`}>
          <g
            className="transition-transform duration-1000 ease-linear"
            style={{ transform: `rotate(${-roll}deg) translateY(${pitch * pxPerDegree}px)` }}
          >
            <rect x="-120" y="-160" width="240" height="160" fill="#2f74b5" />
            <rect x="-120" y="0" width="240" height="160" fill="#74502f" />
            <path d="M-120 0H120" stroke="#fff" strokeWidth="1.2" />
            {[-20, -10, 10, 20].map((degrees) => (
              <g key={degrees} transform={`translate(0 ${-degrees * pxPerDegree})`}>
                <path d="M-10 0H10" stroke="#fff" strokeWidth="1" />
                <text x="13" y="2.5" fontSize="7" fill="#fff">
                  {Math.abs(degrees)}
                </text>
              </g>
            ))}
          </g>
          {[-60, -30, 0, 30, 60].map((degrees) => (
            <path
              key={degrees}
              d={`M0 -48V${degrees ? -43 : -40}`}
              transform={`rotate(${degrees})`}
              stroke="#fff"
              strokeWidth="1.5"
            />
          ))}
        </g>
        <path
          d="M-26 0H-10L-5 5M26 0H10L5 5"
          fill="none"
          stroke="#ffd84d"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <circle r="1.8" fill="#ffd84d" />
      </svg>
    </div>
  );
}

function CompassRose({ heading }: { heading: number }) {
  return (
    <div
      role="img"
      aria-label={`Heading ${Math.round(heading) % 360}° ${compassPoint(heading)}`}
      className="glass relative size-28 shrink-0 rounded-full p-1.5"
    >
      <svg viewBox="-50 -50 100 100" className="size-full text-muted-foreground">
        <g transform={`rotate(${-heading})`}>
          {Array.from({ length: 36 }, (_, i) => (
            <path
              key={i}
              d={`M0 -48V${i % 9 === 0 ? -40 : i % 3 === 0 ? -42 : -45}`}
              transform={`rotate(${i * 10})`}
              stroke="currentColor"
              strokeWidth={i % 9 === 0 ? 2 : 1}
            />
          ))}
          {["N", "E", "S", "W"].map((letter, i) => (
            <text
              key={letter}
              transform={`rotate(${i * 90}) translate(0 -29)`}
              textAnchor="middle"
              fontSize="11"
              fontWeight="700"
              fill={letter === "N" ? "var(--destructive)" : "var(--foreground)"}
            >
              {letter}
            </text>
          ))}
        </g>
        <path d="M0 -50L4 -41H-4Z" fill="var(--primary)" />
      </svg>
      <div className="num absolute inset-0 grid place-items-center text-base font-bold">
        {String(Math.round(heading) % 360).padStart(3, "0")}°
      </div>
    </div>
  );
}

/** Planned height along the route, filled up to where the drone is now. */
function AltitudeProfile({
  route,
  labels,
  markers,
  total,
  flown,
  altitude,
}: {
  route: Waypoint[];
  labels: string[];
  markers: number[];
  total: number;
  flown: number;
  altitude: number;
}) {
  const clip = useId();
  const top = Math.max(20, altitude, ...route.map((w) => w.altitude)) * 1.15;
  const x = (meters: number) => (total ? (meters / total) * 100 : 0);
  const y = (height: number) => 100 - (height / top) * 100;
  // Labels too close to the one before them, or to the last, are left out.
  const readable = new Set([0]);
  let previous = 10;
  markers.forEach((meters, i) => {
    const at = x(meters);
    if (i === 0 || at - previous < 17 || at > 84) return;
    readable.add(i);
    previous = at;
  });
  readable.add(route.length - 1);
  const line = route.map((w, i) => `${x(markers[i]!)},${y(w.altitude)}`).join(" L");
  return (
    <figure className="min-w-0 flex-1">
      <figcaption className="mb-1 text-xs text-muted-foreground">Planned height, m</figcaption>
      <div className="flex gap-1.5">
        <div className="num flex h-[4.25rem] w-6 flex-col justify-between text-right text-[0.6875rem] text-muted-foreground">
          <span>{Math.round(top)}</span>
          <span>0</span>
        </div>
        <div className="min-w-0 flex-1">
          <div
            role="img"
            aria-label={`Height plan: ${route.map((w, i) => `${labels[i]} ${w.altitude} m`).join(", ")}. The drone is at ${Math.round(altitude)} m.`}
            className="relative h-[4.25rem] border-b border-l border-border"
          >
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="size-full">
              <clipPath id={clip}>
                <rect width={x(flown)} height="100" />
              </clipPath>
              <path
                d={`M0,100 L${line} L100,100 Z`}
                fill="var(--primary)"
                fillOpacity="0.28"
                clipPath={`url(#${clip})`}
              />
              <path
                d={`M${line}`}
                fill="none"
                stroke="var(--primary)"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            <span
              className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground ring-2 ring-card"
              style={{ left: `${x(flown)}%`, top: `${y(altitude)}%` }}
            />
          </div>
          <div className="relative mt-1 h-4 text-[0.6875rem] text-muted-foreground" aria-hidden>
            {route.map((w, i) => {
              if (!readable.has(i)) return null;
              const at = x(markers[i]!);
              return (
                <span
                  key={w.id}
                  className={cn(
                    "absolute whitespace-nowrap",
                    i === 0
                      ? ""
                      : i === route.length - 1
                        ? "-translate-x-full"
                        : "-translate-x-1/2",
                  )}
                  style={{ left: `${at}%` }}
                >
                  {labels[i]}
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </figure>
  );
}
