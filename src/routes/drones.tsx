import { Link, createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ArrowRight, Map as MapIcon, Package, ScanEye, ScanSearch, Warehouse } from "lucide-react";
import { BatteryPrediction } from "@/components/aegis/battery-prediction";
import {
  MISSION_STATE_TONE,
  bayWeightKg,
  courierDetail,
  kitsInBay,
  nextCourierStop,
  scoutHeadline,
  scoutStateLabel,
} from "@/components/aegis/drone-status";
import { ScoutCamera } from "@/components/aegis/live-drone-feed";
import { ConnectionStatus, MissionControls } from "@/components/aegis/mission-controls";
import { PersonAvatar } from "@/components/aegis/person";
import {
  KIT_ICON,
  KIT_LABEL,
  TONE_TEXT,
  formatElapsed,
  needLabel,
  peopleInOrder,
  personStatus,
  personTone,
  waitedMs,
} from "@/components/aegis/person-status";
import { Meter, Panel, StatusBadge } from "@/components/aegis/primitives";
import { TelemetryPanel } from "@/components/aegis/telemetry-panel";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { openRescueTargets } from "@/domain/mission/rescue-workflow";
import { DEMO_CLIP } from "@/lib/demo-footage";
import { distanceMeters } from "@/lib/geo";
import { useMission } from "@/lib/mission-store";
import { AREA_SEARCH_TIME_SCALE } from "@/providers/mock/area-search-flight";
import type { VerifiedRescueTarget } from "@/lib/mission-types";
import { cn } from "@/lib/utils";
import {
  COURIER_PHASE_LABEL,
  formatEta,
  type CourierStop,
  type FleetSnapshot,
} from "@/services/api/fleet-service";

type DroneKey = "scout" | "courier";
type Courier = FleetSnapshot["courier"];

export const Route = createFileRoute("/drones")({
  head: () => ({
    meta: [
      { title: "Drones — AeroGuard" },
      {
        name: "description",
        content:
          "The two rescue drones side by side: the scout that finds people with its camera and AI, and the courier that flies their kits out.",
      },
      { property: "og:title", content: "Drones — AeroGuard" },
      {
        property: "og:description",
        content: "Scout camera and flight data, courier kit bay, route and deliveries.",
      },
    ],
  }),
  // ?drone=courier brings that drone into view (the dashboard's Details links use it).
  validateSearch: (search: Record<string, unknown>): { drone?: DroneKey } =>
    search["drone"] === "scout" || search["drone"] === "courier" ? { drone: search["drone"] } : {},
  component: DronesPage,
});

const HIGHLIGHT = "ring-2 ring-primary ring-offset-2 ring-offset-background";

const kitsText = (n: number) => `${n} ${n === 1 ? "kit" : "kits"}`;

function clock(iso: string | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

/** The kit a person gets, by its plain name. */
function kitFor(target: VerifiedRescueTarget | undefined, fallback?: string) {
  const kind = target?.payloadKind;
  return {
    name: kind ? KIT_LABEL[kind] : (fallback ?? target?.payloadName ?? "Supply kit"),
    Icon: kind ? KIT_ICON[kind] : Package,
  };
}

function useTargetsById() {
  const { verifiedRescueTargets } = useMission();
  return useMemo(
    () => new Map(verifiedRescueTargets.map((target) => [target.id, target])),
    [verifiedRescueTargets],
  );
}

/** The two drones side by side: what each is doing, and everything you can do with it. */
function DronesPage() {
  const { drone: requested } = Route.useSearch();
  const { fleet, demoMode } = useMission();
  const [highlight, setHighlight] = useState<DroneKey>();
  const timer = useRef<number | undefined>(undefined);

  // Bring a drone into view (only if it is not already near the top) and flash its card.
  const focus = useCallback((key: DroneKey) => {
    const column = document.getElementById(`drone-${key}`);
    if (column) {
      const top = column.getBoundingClientRect().top;
      if (top < 0 || top > window.innerHeight * 0.6) {
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        column.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
      }
    }
    setHighlight(key);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setHighlight(undefined), 1800);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (requested) focus(requested);
  }, [requested, focus]);

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Drones</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Two drones work as a team: the scout finds people and fixes their GPS position, the
            courier flies their kits out.
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/dashboard">
            <MapIcon /> Show on the map
          </Link>
        </Button>
      </header>

      {/* On a phone the courier sits below the scout's panels; these jump straight to it. */}
      <nav aria-label="Jump to a drone" className="flex gap-2 lg:hidden">
        {(
          [
            ["scout", "Drone 1 · Scout"],
            ["courier", "Drone 2 · Courier"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => focus(key)}
            className="rounded-full border border-border bg-card px-3 py-1.5 text-sm font-medium transition-colors hover:border-primary/40 hover:text-primary"
          >
            {label}
          </button>
        ))}
      </nav>

      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <div id="drone-scout" className="flex min-w-0 scroll-mt-4 flex-col gap-4">
          <ScoutCard highlighted={highlight === "scout"} />
          <ScoutDetails />
        </div>

        <div id="drone-courier" className="flex min-w-0 scroll-mt-4 flex-col gap-4">
          {fleet?.available ? (
            <>
              <CourierCard
                courier={fleet.courier}
                timeScale={fleet.timeScale}
                highlighted={highlight === "courier"}
              />
              <RoutePanel fleet={fleet} />
              <DeliveredPanel />
            </>
          ) : demoMode && !fleet ? (
            <Skeleton className="h-80 rounded-xl" aria-label="Loading the courier drone" />
          ) : (
            <CourierUnavailable
              reason={fleet && !fleet.available ? fleet.reason : undefined}
              highlighted={highlight === "courier"}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function DroneIcon({
  icon: Icon,
  courier,
  pulse,
}: {
  icon: LucideIcon;
  courier?: boolean;
  pulse?: boolean;
}) {
  return (
    <span
      className={cn(
        "relative grid size-11 shrink-0 place-items-center rounded-full",
        courier ? "bg-warning/15 text-warning" : "bg-elevated text-foreground",
      )}
    >
      <Icon className="size-5" aria-hidden />
      {pulse && (
        <span
          aria-hidden
          className={cn(
            "absolute inset-0 rounded-full border motion-safe:animate-ping",
            courier ? "border-warning/40" : "border-foreground/20",
          )}
        />
      )}
    </span>
  );
}

/** One live reading in the strip under a drone's header. */
function Vital({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0 bg-card px-4 py-2.5">
      <dt className="truncate text-xs text-muted-foreground">{label}</dt>
      <dd className="num truncate text-base font-semibold">{value}</dd>
    </div>
  );
}

const SCOUT_TABS = [
  { value: "controls", label: "Flight controls", panel: <MissionControls /> },
  { value: "battery", label: "Battery", panel: <BatteryPrediction /> },
  { value: "flight", label: "Flight data", panel: <TelemetryPanel /> },
  { value: "link", label: "Connection", panel: <ConnectionStatus /> },
] as const;

/** The scout's commands and readings, one panel at a time so both drones stay side by side. */
function ScoutDetails() {
  return (
    <Tabs defaultValue="controls">
      <TabsList aria-label="Scout drone details" className="w-full justify-start overflow-x-auto">
        {SCOUT_TABS.map((tab) => (
          <TabsTrigger key={tab.value} value={tab.value} className="flex-1">
            {tab.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {SCOUT_TABS.map((tab) => (
        <TabsContent key={tab.value} value={tab.value}>
          {tab.panel}
        </TabsContent>
      ))}
    </Tabs>
  );
}

function ScoutCard({ highlighted }: { highlighted: boolean }) {
  const { fleet, drone, telemetry, verifiedRescueTargets, missionState, demoMode, areaSearch } =
    useMission();
  const people = useMemo(() => peopleInOrder(verifiedRescueTargets).all, [verifiedRescueTargets]);
  const waiting = openRescueTargets(verifiedRescueTargets).length;
  const flying =
    missionState === "ACTIVE" && areaSearch?.phase !== "AT_BASE" && areaSearch?.phase !== "DONE";

  return (
    <section
      aria-labelledby="scout-title"
      className={cn(
        "panel overflow-hidden transition-shadow duration-700",
        highlighted && HIGHLIGHT,
      )}
    >
      <header className="flex items-start gap-3 p-4">
        <DroneIcon icon={ScanEye} pulse={flying} />
        <div className="min-w-0 flex-1">
          <div className="text-xs text-muted-foreground">
            Drone 1 · Scout{" "}
            <span className="num">{fleet?.available ? fleet.scout.id : drone.id}</span>
          </div>
          <h2 id="scout-title" className="text-lg font-semibold leading-snug">
            {scoutHeadline(missionState, waiting, areaSearch)}
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Flies over the flood with a camera. The AI spots people in its video and turns each one
            into a GPS position.
            {areaSearch &&
              ` This drone is simulated: its search plays ${AREA_SEARCH_TIME_SCALE}× faster.`}
          </p>
        </div>
        <StatusBadge tone={MISSION_STATE_TONE[missionState]} pulse={flying}>
          <span>{scoutStateLabel(missionState, areaSearch)}</span>
        </StatusBadge>
      </header>

      <ScoutCamera />
      {demoMode && <p className="px-4 pt-1.5 text-xs text-muted-foreground">{DEMO_CLIP.credit}</p>}

      <dl className="mt-1.5 grid grid-cols-2 gap-px border-y border-border bg-border sm:grid-cols-4">
        <Vital label="Battery" value={`${telemetry.battery.toFixed(0)}%`} />
        <Vital label="Height" value={`${telemetry.altitude.toFixed(0)} m`} />
        <Vital label="Speed" value={`${telemetry.speed.toFixed(1)} m/s`} />
        <Vital label="Signal" value={`${telemetry.signal.toFixed(0)}%`} />
      </dl>

      <div className="p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold">People found</h3>
          {people.length > 0 && (
            <span className="text-xs text-muted-foreground">
              {people.length} found · {waiting} still waiting
            </span>
          )}
        </div>
        {people.length ? (
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {people.map((person) => (
              <li key={person.id}>
                <Link
                  to="/alerts"
                  search={{ target: person.id }}
                  className="flex items-center gap-3 rounded-lg border border-border bg-surface p-2.5 transition-colors hover:border-primary/40"
                >
                  <PersonAvatar target={person} size="sm" />
                  <span className="min-w-0">
                    <span className="num block text-sm font-medium">{person.id}</span>
                    <span className={cn("line-clamp-2 text-xs", TONE_TEXT[personTone(person)])}>
                      {personStatus(person, fleet)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">
            No one confirmed yet. Scan the scout's video with the AI to find people.
          </p>
        )}
        <Button asChild size="sm" variant={people.length ? "outline" : "default"} className="mt-4">
          <Link to="/detection">
            <ScanSearch /> {people.length ? "Scan the video again" : "Scan for people"}
          </Link>
        </Button>
      </div>
    </section>
  );
}

function CourierCard({
  courier,
  timeScale,
  highlighted,
}: {
  courier: Courier;
  /** Demo flights are compressed by this factor. */
  timeScale: number;
  highlighted: boolean;
}) {
  const targets = useTargetsById();
  const busy = courier.phase !== "AT_BASE";
  const bay = kitsInBay(courier);
  const bayKg = bayWeightKg(courier);

  return (
    <section
      aria-labelledby="courier-title"
      className={cn(
        "panel overflow-hidden transition-shadow duration-700",
        highlighted && HIGHLIGHT,
      )}
    >
      <header className="flex items-start gap-3 p-4">
        <DroneIcon icon={Package} courier={busy} pulse={busy} />
        <div className="min-w-0 flex-1">
          <div className="text-xs text-muted-foreground">
            Drone 2 · Courier <span className="num">{courier.id}</span>
          </div>
          <h2
            id="courier-title"
            className={cn("text-lg font-semibold leading-snug", busy && "text-warning")}
          >
            {COURIER_PHASE_LABEL[courier.phase]}
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{courierDetail(courier)}</p>
        </div>
      </header>

      <dl className="grid grid-cols-2 gap-px border-y border-border bg-border sm:grid-cols-4">
        <Vital label="Battery" value={`${courier.battery.toFixed(0)}%`} />
        <Vital label="Height" value={`${courier.altitude.toFixed(0)} m`} />
        <Vital label="Speed" value={`${courier.speedMps} m/s`} />
        <Vital label="Trips" value={courier.sorties} />
      </dl>

      <div className="p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold">Kit bay</h3>
          <span className="num text-xs text-muted-foreground">
            <span className="text-foreground">{bayKg}</span> / {courier.capacityKg} kg
          </span>
        </div>
        <div className="mt-2">
          <Meter value={(bayKg / courier.capacityKg) * 100} className="bg-warning" />
        </div>
        {bay.length ? (
          <ul className="mt-2 divide-y divide-border" aria-label="Kits in the bay">
            {bay.map((stop) => {
              const kit = kitFor(targets.get(stop.targetId), stop.payloadName);
              return (
                <li key={stop.supplyMissionId} className="flex items-center gap-3 py-2 text-sm">
                  <kit.Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">
                    {kit.name} <span className="text-muted-foreground">for</span>{" "}
                    <span className="num">{stop.targetId}</span>
                  </span>
                  <span className="num shrink-0 text-xs text-muted-foreground">
                    {stop.weightKg} kg
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">
            Empty. Kits are loaded at base when a delivery is dispatched.
          </p>
        )}
        {courier.queued.length > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            Waiting for the next flight:{" "}
            <span className="num">{courier.queued.map((item) => item.targetId).join(", ")}</span>
          </p>
        )}
      </div>

      <p className="border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
        Carries up to {courier.capacityKg} kg. It flies the shortest route through the drop points
        at {courier.cruiseAltitudeM} m and {courier.cruiseSpeedMps} m/s, comes down to{" "}
        {courier.dropAltitudeM} m to release each kit, and gets a fresh battery back at base. This
        drone is simulated: its flights play {timeScale}× faster.
      </p>
    </section>
  );
}

type Leg = "done" | "flying" | "ahead" | "skipped";

const LEG_LINE: Record<Leg, string> = {
  done: "bg-success/60",
  flying:
    "bg-[repeating-linear-gradient(to_bottom,var(--color-warning)_0_5px,transparent_5px_9px)] motion-safe:animate-pulse",
  ahead: "bg-border",
  skipped: "bg-border",
};

/** One point on the route: a marker on the line, and what happens there. */
function RouteRow({
  marker,
  leg,
  children,
}: {
  marker: ReactNode;
  /** The leg from this point to the next; none for the last point. */
  leg?: Leg | undefined;
  children: ReactNode;
}) {
  return (
    <li className="relative flex gap-3 pb-5 last:pb-0">
      {leg && (
        <span
          aria-hidden
          className={cn(
            "absolute bottom-1 left-4 top-10 w-0.5 -translate-x-1/2 rounded-full",
            LEG_LINE[leg],
          )}
        />
      )}
      <span className="relative shrink-0">{marker}</span>
      <div className="min-w-0 flex-1 pt-0.5">{children}</div>
    </li>
  );
}

function BaseMarker() {
  return (
    <span className="grid size-8 place-items-center rounded-full bg-elevated text-muted-foreground">
      <Warehouse className="size-4" aria-hidden />
    </span>
  );
}

function RoutePanel({ fleet }: { fleet: FleetSnapshot }) {
  const { courier, base } = fleet;
  const targets = useTargetsById();
  const stops = courier.stops;

  if (!stops.length)
    return (
      <Panel title="Route" bodyClassName="p-4">
        <div className="flex items-start gap-3">
          <BaseMarker />
          <div className="min-w-0">
            <p className="text-sm font-medium">No flight right now</p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {courier.queued.length
                ? `${kitsText(courier.queued.length)} will be loaded for the next flight.`
                : "When a kit is approved and dispatched on the Rescue board, the courier loads every kit that fits and plans the shortest route through the drop points."}
            </p>
            <Button asChild variant="outline" size="sm" className="mt-3">
              <Link to="/alerts">
                Open the Rescue board <ArrowRight />
              </Link>
            </Button>
          </div>
        </div>
      </Panel>
    );

  const next = nextCourierStop(courier);
  const points = [base, ...stops, base];
  const legKm = points.slice(1).map((point, i) => distanceMeters(points[i]!, point) / 1000);
  const totalKm = legKm.reduce((sum, km) => sum + km, 0);
  const totalKg = Math.round(stops.reduce((sum, stop) => sum + stop.weightKg, 0) * 10) / 10;
  const loading = courier.phase === "LOADING";
  const trip = loading ? courier.sorties + 1 : courier.sorties;

  // The leg that ends at a stop: flown, being flown, or still ahead.
  const legTo = (stop: CourierStop): Leg => {
    if (stop.status === "DELIVERED") return "done";
    if (stop.status === "SKIPPED") return "skipped";
    if (stop === next && courier.phase === "DROPPING") return "done";
    if (stop === next && courier.phase === "EN_ROUTE") return "flying";
    return "ahead";
  };
  const homeLeg: Leg = courier.phase === "RETURNING" ? "flying" : "ahead";

  return (
    <Panel
      title="Route"
      eyebrow={`Trip ${trip}`}
      action={
        <span className="num text-xs text-muted-foreground">
          {totalKm.toFixed(1)} km round trip
        </span>
      }
      bodyClassName="p-4"
    >
      <ol aria-label="Courier route">
        <RouteRow marker={<BaseMarker />} leg={legTo(stops[0]!)}>
          <div className="text-sm font-medium">Base</div>
          <div className="text-xs text-muted-foreground">
            {loading
              ? "Loading the kits, taking off in a moment"
              : `Took off with ${kitsText(stops.length)}, ${totalKg} kg`}
          </div>
        </RouteRow>

        {stops.map((stop, index) => {
          const target = targets.get(stop.targetId);
          const kit = kitFor(target, stop.payloadName);
          const after = stops[index + 1];
          const isNext = stop === next;
          const eta = formatEta(stop.etaSeconds ?? 0);
          const status =
            stop.status === "DELIVERED"
              ? { text: `Kit dropped at ${clock(stop.deliveredAt)}`, tone: "text-success" }
              : stop.status === "SKIPPED"
                ? {
                    text: "Skipped: the rescue was closed before the drop",
                    tone: "text-muted-foreground",
                  }
                : stop.status === "LOADING"
                  ? { text: `Loading at base · drop in ${eta}`, tone: "text-muted-foreground" }
                  : isNext && courier.phase === "DROPPING"
                    ? {
                        text: `Overhead now, releasing the kit from ${courier.dropAltitudeM} m`,
                        tone: "text-warning",
                      }
                    : isNext
                      ? { text: `Flying there · arrives in ${eta}`, tone: "text-warning" }
                      : { text: `Arrives in ${eta}`, tone: "text-muted-foreground" };
          return (
            <RouteRow
              key={stop.supplyMissionId}
              marker={
                target ? (
                  <PersonAvatar target={target} size="sm" />
                ) : (
                  <span className="grid size-8 place-items-center rounded-full bg-elevated text-muted-foreground">
                    <Package className="size-4" aria-hidden />
                  </span>
                )
              }
              leg={after ? legTo(after) : homeLeg}
            >
              <div className="flex items-baseline justify-between gap-3">
                <Link
                  to="/alerts"
                  search={{ target: stop.targetId }}
                  className="min-w-0 truncate text-sm font-medium hover:text-primary hover:underline"
                >
                  <span className="num">{stop.targetId}</span>
                  {target && (
                    <span className="font-normal text-muted-foreground">
                      {" "}
                      · {needLabel(target)}
                    </span>
                  )}
                </Link>
                <span className="num shrink-0 text-xs text-muted-foreground">
                  {legKm[index]!.toFixed(1)} km
                </span>
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                <kit.Icon className="size-3.5 shrink-0" aria-hidden />
                {kit.name} · {stop.weightKg} kg
              </div>
              <div className={cn("mt-0.5 text-xs font-medium", status.tone)}>{status.text}</div>
            </RouteRow>
          );
        })}

        <RouteRow marker={<BaseMarker />}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm font-medium">Back to base</span>
            <span className="num shrink-0 text-xs text-muted-foreground">
              {legKm[stops.length]!.toFixed(1)} km
            </span>
          </div>
          <div
            className={cn(
              "text-xs",
              courier.phase === "RETURNING" ? "font-medium text-warning" : "text-muted-foreground",
            )}
          >
            {courier.phase === "RETURNING"
              ? `Flying home · lands in ${formatEta(courier.homeEtaSeconds)}`
              : `Lands in about ${formatEta(courier.homeEtaSeconds)}`}
          </div>
        </RouteRow>
      </ol>
    </Panel>
  );
}

/** Every kit dropped this session, newest first. */
function DeliveredPanel() {
  const { verifiedRescueTargets } = useMission();
  const delivered = useMemo(
    () => peopleInOrder(verifiedRescueTargets).helped,
    [verifiedRescueTargets],
  );
  const totalKg =
    Math.round(delivered.reduce((sum, target) => sum + (target.totalWeightKg ?? 0), 0) * 10) / 10;

  return (
    <Panel
      title="Kits delivered"
      eyebrow={delivered.length ? `${kitsText(delivered.length)} · ${totalKg} kg` : "This session"}
      bodyClassName="p-0"
    >
      {delivered.length ? (
        <ul className="divide-y divide-border">
          {delivered.map((target) => {
            const kit = kitFor(target);
            return (
              <li key={target.id}>
                <Link
                  to="/alerts"
                  search={{ target: target.id }}
                  className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-elevated/50"
                >
                  <PersonAvatar target={target} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="num block text-sm font-medium">{target.id}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {kit.name}
                      {target.totalWeightKg !== undefined && ` · ${target.totalWeightKg} kg`}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-xs">
                    <span className="num block">{clock(target.deliveredAt)}</span>
                    <span className="block text-muted-foreground">
                      waited {formatElapsed(waitedMs(target, Date.now()))}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="p-4 text-sm text-muted-foreground">
          No kits dropped yet. Each drop is listed here with the time it landed.
        </p>
      )}
    </Panel>
  );
}

function CourierUnavailable({
  reason,
  highlighted,
}: {
  reason: string | undefined;
  highlighted: boolean;
}) {
  return (
    <section
      aria-labelledby="courier-title"
      className={cn("panel p-4 transition-shadow duration-700", highlighted && HIGHLIGHT)}
    >
      <div className="flex items-start gap-3">
        <DroneIcon icon={Package} />
        <div className="min-w-0">
          <div className="text-xs text-muted-foreground">Drone 2 · Courier</div>
          <h2 id="courier-title" className="text-lg font-semibold leading-snug">
            Not connected
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {reason ?? "The two-drone courier simulation runs in demo mode only."}
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Without it, the commander confirms each kit drop on the Rescue board once the ground
            team reports it.
          </p>
          <Button asChild variant="outline" size="sm" className="mt-3">
            <Link to="/alerts">
              Open the Rescue board <ArrowRight />
            </Link>
          </Button>
        </div>
      </div>
    </section>
  );
}
