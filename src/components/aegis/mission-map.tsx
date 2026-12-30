import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import type { Map as LibreMap, MapLibreEvent } from "maplibre-gl";
import { Check, Crosshair, Layers, Maximize, Minus, Plus, Users } from "lucide-react";
import { useMission } from "@/lib/mission-store";
import { useViewSettings } from "@/lib/view-settings";
import { distanceMeters } from "@/lib/geo";
import { cn } from "@/lib/utils";
import { runtimeConfig } from "@/config/runtime";
import { orderRescueTargets } from "@/domain/mission/rescue-workflow";
import { waypointLabels } from "@/domain/telemetry/flight-route";
import { COURIER_PHASE_LABEL, formatEta, type FleetState } from "@/services/api/fleet-service";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Telemetry, VerifiedRescueTarget, Waypoint } from "@/lib/mission-types";
import {
  MapCanvas,
  MapLine,
  MapMarker,
  MapPatches,
  useMap,
  type Ground,
  type LatLng,
  type SatelliteStatus,
} from "./map/map-canvas";
import { DroneMarker } from "./map/drone-marker";
import { satelliteSource } from "./map/ground";
import { searchedStrips } from "@/domain/telemetry/area-search";
import type { AreaSearch } from "@/providers/mock/area-search-flight";
import { scoutStateLabel } from "./drone-status";
import { PersonAvatar } from "./person";
import { TONE_VAR, needLabel, personStatus, personTone, useNow } from "./person-status";

/** Space (in rem) taken by panels floating over the map, so the map frames the rest. */
export interface MapInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const ZERO_INSETS: MapInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/** People whose pins or labels would overlap on screen (px) share one group pin. */
const CLUSTER_PX = { x: 150, y: 56 };
const TILT = 58;
const TILTED_BEARING = -18;
const FOLLOW_ZOOM = 16.4;
const COURIER_REPORT_MS = 1000;

/** What the camera keeps in frame. "free": the operator moved it, so leave it alone. */
type Framing = "all" | "people" | "follow" | "free";

const toLatLng = ([lat, lng]: readonly [number, number]): LatLng => ({ lat, lng });

/**
 * The live map: both drones, the people, the search route and the courier's route.
 * "overview" frames the whole rescue flat, for the dashboard; "flight" tilts the map and flies
 * along with the scout.
 */
export function MissionMap({
  className,
  view = "overview",
  scout,
  route,
  flown = true,
  insets = ZERO_INSETS,
}: {
  className?: string | undefined;
  view?: "overview" | "flight";
  /** Null while no drone reports its position. */
  scout: Telemetry | null;
  route: Waypoint[];
  /** False while the route is only a plan, so it is not joined to the drone. */
  flown?: boolean;
  insets?: MapInsets | undefined;
}) {
  const { verifiedRescueTargets, fleet, home, geofence, noFlyZone, areaSearch } = useMission();
  // A plan opened next to the flight is drawn instead of the search.
  const search = flown ? areaSearch : null;
  const { presenting } = useViewSettings();
  const flight = view === "flight";
  const [map, setMap] = useState<LibreMap | null>(null);
  // Searched ground is easiest to read from straight above.
  const [tilted, setTilted] = useState(flight && !areaSearch);
  const [framing, setFraming] = useState<Framing>(
    flight && scout && !areaSearch ? "follow" : "all",
  );
  const [ground, setGround] = useState<Ground>(satelliteSource ? "satellite" : "street");
  const [satellite, setSatellite] = useState<SatelliteStatus>("off");
  const [showZones, setShowZones] = useState(!flight);
  const [showRoute, setShowRoute] = useState(true);

  // The area's edge and the no-fly zone explain the shape of the search.
  const searching = search !== null;
  const wasSearching = useRef(searching);
  useEffect(() => {
    if (searching) setShowZones(true);
    if (wasSearching.current !== searching && flight) setTilted(!searching);
    wasSearching.current = searching;
  }, [flight, searching]);

  const people = useMemo(() => orderRescueTargets(verifiedRescueTargets), [verifiedRescueTargets]);

  // Panels are sized in rem, which grows in presentation mode.
  const [rootFontPx, setRootFontPx] = useState(16);
  useEffect(() => {
    setRootFontPx(parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
  }, [presenting]);
  const padding = useMemo(
    () => ({
      top: insets.top * rootFontPx,
      right: insets.right * rootFontPx,
      bottom: insets.bottom * rootFontPx,
      left: insets.left * rootFontPx,
    }),
    [insets, rootFontPx],
  );

  // What must be on screen, as text so the camera moves only when a place really changes.
  const placesKey = useMemo(() => {
    const places: LatLng[] =
      framing === "people" && people.length
        ? people
        : [...route, ...people, ...(route.length ? [] : [home])];
    return JSON.stringify(places.map((p) => [p.lng, p.lat]));
  }, [framing, home, people, route]);

  /** Following and the operator's own zooming must not fight over the camera. */
  const holdUntil = useRef(0);
  useEffect(() => {
    if (!map) return;
    const onDrag = () => setFraming("free");
    const onGesture = (event: MapLibreEvent) => {
      if (event.originalEvent) holdUntil.current = performance.now() + 500;
    };
    map.on("dragstart", onDrag);
    map.on("zoom", onGesture);
    map.on("rotate", onGesture);
    map.on("pitch", onGesture);
    return () => {
      map.off("dragstart", onDrag);
      map.off("zoom", onGesture);
      map.off("rotate", onGesture);
      map.off("pitch", onGesture);
    };
  }, [map]);

  // A different route is worth seeing whole; a drone that starts reporting is worth following.
  const routeId = route.map((w) => w.id).join();
  const shownRoute = useRef(routeId);
  useEffect(() => {
    if (shownRoute.current === routeId) return;
    shownRoute.current = routeId;
    setFraming("all");
  }, [routeId]);
  const reporting = scout !== null;
  const wasReporting = useRef(reporting);
  useEffect(() => {
    if (flight && reporting && !wasReporting.current) setFraming("follow");
    wasReporting.current = reporting;
  }, [flight, reporting]);

  const scoutRef = useRef(scout);
  scoutRef.current = scout;
  const firstFrame = useRef(true);

  const frameCamera = useCallback(() => {
    if (!map) return;
    map.setPadding(padding);
    const duration = firstFrame.current ? 0 : 900;
    firstFrame.current = false;
    const pose = { pitch: tilted ? TILT : 0, bearing: tilted ? TILTED_BEARING : 0 };
    const at = scoutRef.current;
    if (framing === "free") return void map.easeTo({ ...pose, duration });
    holdUntil.current = performance.now() + duration;
    if (framing === "follow" && at)
      return void map.easeTo({
        ...pose,
        center: [at.lng, at.lat],
        zoom: Math.max(map.getZoom(), FOLLOW_ZOOM),
        duration,
      });
    const places = JSON.parse(placesKey) as [number, number][];
    const lngs = places.map(([lng]) => lng);
    const lats = places.map(([, lat]) => lat);
    const camera = map.cameraForBounds(
      [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      // Pin labels hang off to the right.
      {
        padding: { top: 70, bottom: 60, left: 60, right: 170 },
        maxZoom: framing === "people" ? 18 : 17,
        bearing: pose.bearing,
      },
    );
    if (!camera) return;
    // A tilted camera shows less ground at the near edge, so stand back a little.
    map.easeTo({ ...pose, ...camera, zoom: (camera.zoom ?? 15) - (tilted ? 0.25 : 0), duration });
  }, [framing, map, padding, placesKey, tilted]);

  useEffect(() => frameCamera(), [frameCamera]);
  useEffect(() => {
    if (!map) return;
    map.on("resize", frameCamera);
    return () => void map.off("resize", frameCamera);
  }, [frameCamera, map]);

  // Fly along with the scout: one straight move per position report.
  const scoutLat = scout?.lat;
  const scoutLng = scout?.lng;
  useEffect(() => {
    if (!map || framing !== "follow" || scoutLat === undefined || scoutLng === undefined) return;
    if (performance.now() < holdUntil.current) return;
    map.easeTo({
      center: [scoutLng, scoutLat],
      duration: runtimeConfig.telemetryIntervalMs,
      easing: (t) => t,
    });
  }, [framing, map, scoutLat, scoutLng]);

  const zoomBy = (step: number) => {
    if (!map) return;
    holdUntil.current = performance.now() + 350;
    if (framing !== "follow") setFraming("free");
    map.easeTo({ zoom: map.getZoom() + step, duration: 300 });
  };

  return (
    <div data-mission-map className={cn("relative isolate overflow-hidden bg-surface", className)}>
      <MapCanvas
        ground={ground}
        center={scout ?? route[0] ?? home}
        onMap={setMap}
        onSatelliteStatus={setSatellite}
        creditAt={
          flight ? { top: 56, bottom: "auto", left: Math.max(12, padding.left) } : undefined
        }
      >
        {showZones && <Zones geofence={geofence} noFlyZone={noFlyZone} named={searching} />}
        {search && scout ? (
          <AreaSearchLayer search={search} scout={scout} showRoute={showRoute} />
        ) : (
          showRoute && <SearchRoute route={route} scout={flown ? scout : null} pills={flight} />
        )}
        <BaseMarker at={home} hidden={flight && showRoute && route.length > 0 && !search} />
        <People people={people} fleet={fleet} onZoom={() => setFraming("people")} />
        {scout && <Scout telemetry={scout} card={flight} />}
        <Courier />
        {scout && (
          <ScoutEdgeChip scout={scout} padding={padding} onFind={() => setFraming("follow")} />
        )}
        {flight && <ScaleBar left={padding.left} />}
      </MapCanvas>

      <div
        className={cn(
          "absolute right-3 z-10 flex gap-1.5",
          flight ? "top-3 flex-col items-end" : "bottom-3",
        )}
      >
        <div
          role="group"
          aria-label="Map angle"
          className="flex h-9 overflow-hidden rounded-md border border-border bg-card/90 text-xs font-semibold shadow-[var(--shadow-panel)] backdrop-blur-sm"
        >
          {[false, true].map((mode) => (
            <button
              key={String(mode)}
              type="button"
              aria-pressed={tilted === mode}
              onClick={() => setTilted(mode)}
              className={cn(
                "px-2.5",
                tilted === mode
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {mode ? "3D" : "2D"}
            </button>
          ))}
        </div>
        <MapButton
          icon={Maximize}
          label="Show everything"
          pressed={framing === "all"}
          onClick={() => setFraming("all")}
        />
        {people.length > 0 && (
          <MapButton
            icon={Users}
            label="Zoom to the people"
            pressed={framing === "people"}
            onClick={() => setFraming("people")}
          />
        )}
        {scout && (
          <MapButton
            icon={Crosshair}
            label="Follow the scout drone"
            pressed={framing === "follow"}
            onClick={() => setFraming("follow")}
          />
        )}
        <MapButton icon={Plus} label="Zoom in" onClick={() => zoomBy(0.75)} />
        <MapButton icon={Minus} label="Zoom out" onClick={() => zoomBy(-0.75)} />
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="Map layers"
              title="Map layers"
              className={mapButtonClass}
            >
              <Layers className="size-4" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-64 space-y-1 p-2 text-sm">
            <LayerOption
              label="Satellite photos"
              hint={
                satellite === "off"
                  ? "Needs a free MapTiler key in .env"
                  : satellite === "failed"
                    ? "No connection, showing the street map"
                    : undefined
              }
              on={ground === "satellite" && satellite !== "off" && satellite !== "failed"}
              disabled={satellite === "off"}
              onClick={() => setGround("satellite")}
            />
            <LayerOption
              label="Street map"
              hint="Works offline. Building heights are approximate"
              on={ground === "street" || satellite === "off" || satellite === "failed"}
              onClick={() => setGround("street")}
            />
            <div className="my-1 border-t border-border" />
            <LayerOption
              label="Search route"
              on={showRoute}
              onClick={() => setShowRoute((v) => !v)}
            />
            <LayerOption
              label="Geofence and no-fly zone"
              on={showZones}
              onClick={() => setShowZones((v) => !v)}
            />
          </PopoverContent>
        </Popover>
      </div>

      {!flight && (
        <div
          className="glass absolute bottom-3 z-10 hidden flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 text-xs text-muted-foreground xl:flex"
          style={{ left: padding.left || 12 }}
        >
          <LegendDot color="var(--destructive)" label="Needs help" />
          <LegendDot color="var(--warning)" label="Kit on the way" />
          <LegendDot color="var(--success)" label="Helped" />
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded-full bg-warning" /> Courier route
          </span>
        </div>
      )}
    </div>
  );
}

const mapButtonClass =
  "grid size-9 place-items-center rounded-md border border-border bg-card/90 text-muted-foreground shadow-[var(--shadow-panel)] backdrop-blur-sm transition-colors hover:text-foreground";

function MapButton({
  icon: Icon,
  label,
  onClick,
  pressed,
}: {
  icon: typeof Plus;
  label: string;
  onClick: () => void;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      className={cn(mapButtonClass, pressed && "border-primary/50 text-primary")}
    >
      <Icon className="size-4" />
    </button>
  );
}

function LayerOption({
  label,
  hint,
  on,
  disabled,
  onClick,
}: {
  label: string;
  hint?: string | undefined;
  on: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left enabled:hover:bg-accent"
    >
      <Check className={cn("mt-0.5 size-4 shrink-0 text-primary", !on && "invisible")} />
      <span>
        <span className={cn(disabled && "text-muted-foreground")}>{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
    </button>
  );
}

/** Re-renders while the camera moves, a few times a second. */
function useCameraTick() {
  const { map } = useMap();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let timer: number | undefined;
    const bump = () => {
      timer ??= window.setTimeout(() => {
        timer = undefined;
        setTick((n) => n + 1);
      }, 120);
    };
    map.on("move", bump);
    return () => {
      map.off("move", bump);
      window.clearTimeout(timer);
    };
  }, [map]);
  return tick;
}

function Zones({
  geofence,
  noFlyZone,
  named,
}: {
  geofence: readonly [number, number][];
  noFlyZone: readonly [number, number][];
  /** Write on the map what the no-fly zone is. */
  named: boolean;
}) {
  const { palette } = useMap();
  const fence = useMemo(() => geofence.map(toLatLng), [geofence]);
  const noFly = useMemo(() => noFlyZone.map(toLatLng), [noFlyZone]);
  return (
    <>
      <MapLine
        id="geofence"
        points={fence}
        color={palette.muted}
        width={1.5}
        opacity={0.7}
        dash={[4, 3]}
        fill={0}
      />
      <MapLine
        id="no-fly"
        points={noFly}
        color={palette.muted}
        width={1.5}
        dash={[1.5, 2]}
        fill={0.16}
      />
      {named && (
        <MapMarker
          lat={noFly.reduce((sum, p) => sum + p.lat, 0) / noFly.length}
          lng={noFly.reduce((sum, p) => sum + p.lng, 0) / noFly.length}
        >
          <MarkerLabel className="-top-2.5">No-fly zone</MarkerLabel>
        </MapMarker>
      )}
    </>
  );
}

function SearchRoute({
  route,
  scout,
  pills,
}: {
  route: Waypoint[];
  scout: Telemetry | null;
  pills: boolean;
}) {
  const { palette } = useMap();
  const labels = useMemo(() => waypointLabels(route), [route]);
  const next = route.findIndex((w) => w.status === "CURRENT");
  // Flown legs end at the drone, and the rest of the route starts there.
  const flown = useMemo<LatLng[]>(
    () => (next > 0 ? [...route.slice(0, next), ...(scout ? [scout] : [])] : []),
    [next, route, scout],
  );
  const ahead = useMemo<LatLng[]>(
    () => (next > 0 ? [...(scout ? [scout] : []), ...route.slice(next)] : route),
    [next, route, scout],
  );
  const color = pills ? palette.primary : palette.muted;
  return (
    <>
      {flown.length > 1 && (
        <MapLine id="route-flown" points={flown} color={color} width={2.5} casing={pills} />
      )}
      {ahead.length > 1 && (
        <MapLine
          id="route-ahead"
          points={ahead}
          color={color}
          width={2.5}
          dash={[2.5, 2]}
          casing={pills}
        />
      )}
      {route.map((point, index) => {
        // Launch and landing share one place, so they share one label.
        const landing = point.kind === "RETURN" && route[0]?.kind === "HOME";
        if (landing || (!pills && (point.kind === "HOME" || point.kind === "RETURN"))) return null;
        const label =
          point.kind === "HOME" && route.at(-1)?.kind === "RETURN"
            ? `${labels[index]} / RTB`
            : labels[index];
        const current =
          point.status === "CURRENT" ||
          (point.kind === "HOME" &&
            route.at(-1)?.kind === "RETURN" &&
            route.at(-1)?.status === "CURRENT");
        return (
          <MapMarker key={point.id} lat={point.lat} lng={point.lng} zIndex={2}>
            {pills ? (
              <div className="pointer-events-none" title={point.name}>
                <span className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary bg-card" />
                <span className="absolute bottom-0 h-5 w-px bg-primary" />
                <span
                  className={cn(
                    "absolute bottom-5 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold shadow-[var(--shadow-float)]",
                    current
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card/95 text-foreground",
                  )}
                >
                  {point.status === "COMPLETE" && !current && (
                    <Check className="size-3 text-success" />
                  )}
                  {label}
                </span>
              </div>
            ) : (
              <span
                title={`Waypoint ${point.name}`}
                className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-muted-foreground bg-surface"
              />
            )}
          </MapMarker>
        );
      })}
    </>
  );
}

/** The ground the camera has seen, the lanes flown, and the way still to go. */
function AreaSearchLayer({
  search,
  scout,
  showRoute,
}: {
  search: AreaSearch;
  scout: Telemetry;
  showRoute: boolean;
}) {
  const { palette } = useMap();
  const { plan, seen, leg, path, resumeAt, phase } = search;
  const strips = useMemo(() => searchedStrips(plan, seen), [plan, seen]);
  const flown = useMemo<LatLng[]>(
    () => [...plan.route.slice(1, leg), ...(leg > 1 ? [resumeAt ?? scout] : [])],
    [leg, plan, resumeAt, scout],
  );
  const lanesAhead = useMemo<LatLng[]>(
    () => [resumeAt ?? scout, ...plan.route.slice(leg, -1)],
    [leg, plan, resumeAt, scout],
  );
  const transit = useMemo<LatLng[]>(() => (path.length ? [scout, ...path] : []), [path, scout]);
  const over = phase === "DONE" || leg >= plan.route.length - 1;
  return (
    <>
      <MapPatches id="searched" rings={strips} color={palette.primary} opacity={0.34} />
      {showRoute && flown.length > 1 && !over && (
        <MapLine id="lanes-flown" points={flown} color={palette.primary} width={2} opacity={0.9} />
      )}
      {showRoute && lanesAhead.length > 1 && !over && (
        <MapLine
          id="lanes-ahead"
          points={lanesAhead}
          color={palette.primary}
          width={1.5}
          opacity={0.75}
          dash={[3, 3]}
        />
      )}
      {showRoute && transit.length > 1 && (
        <MapLine
          id="search-transit"
          points={transit}
          color={palette.primary}
          width={2.5}
          dash={[2.5, 2]}
          casing
        />
      )}
    </>
  );
}

function BaseMarker({ at, hidden }: { at: LatLng; hidden: boolean }) {
  if (hidden) return null;
  return (
    <MapMarker lat={at.lat} lng={at.lng} zIndex={3}>
      <div
        title="Drone base"
        className="absolute grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-md border-2 border-foreground/70 bg-card text-xs font-bold text-foreground shadow-[var(--shadow-panel)]"
      >
        H
      </div>
      <MarkerLabel className="top-4">Base</MarkerLabel>
    </MapMarker>
  );
}

function MarkerLabel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "pointer-events-none absolute -translate-x-1/2 whitespace-nowrap rounded-md bg-card/90 px-1.5 text-xs font-medium text-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}

function People({
  people,
  fleet,
  onZoom,
}: {
  people: VerifiedRescueTarget[];
  fleet: FleetState | null;
  onZoom: () => void;
}) {
  const { map } = useMap();
  const now = useNow(1000);
  const tick = useCameraTick();
  // People close together on screen share one pin until you zoom in.
  const clusters = useMemo(() => {
    const groups: { x: number; y: number; members: VerifiedRescueTarget[] }[] = [];
    for (const person of people) {
      const p = map.project([person.lng, person.lat]);
      const near = groups.find(
        (g) => Math.abs(g.x - p.x) < CLUSTER_PX.x && Math.abs(g.y - p.y) < CLUSTER_PX.y,
      );
      if (near) near.members.push(person);
      else groups.push({ x: p.x, y: p.y, members: [person] });
    }
    return groups.map((g) => g.members);
    // The camera tick stands for the map's position and zoom.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, people, tick]);

  return clusters.map((members) => (
    <MapMarker
      key={members.map((m) => m.id).join("+")}
      lat={members[0]!.lat}
      lng={members[0]!.lng}
      zIndex={5}
    >
      {members.length === 1 ? (
        <PersonPin target={members[0]!} now={now} fleet={fleet} />
      ) : (
        <GroupPin members={members} now={now} onZoom={onZoom} />
      )}
    </MapMarker>
  ));
}

export function signalLabel(signal: number) {
  return signal >= 75 ? "Strong" : signal >= 45 ? "Fair" : "Weak";
}

function Scout({ telemetry, card }: { telemetry: Telemetry; card: boolean }) {
  const { drone, missionState, demoMode, areaSearch } = useMission();
  const { palette } = useMap();
  // Each report is a new telemetry object, so this is when the drone was last heard from.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const lastContact = useMemo(() => new Date(), [telemetry]);
  const id = telemetry.deviceId ?? drone.id;
  return (
    <DroneMarker
      pose={telemetry}
      color={palette.primary}
      reportMs={runtimeConfig.telemetryIntervalMs}
      showCamera
      zIndex={6}
      title={`Scout drone, heading ${telemetry.heading.toFixed(0)}°`}
    >
      {card ? (
        <div className="glass pointer-events-none absolute bottom-7 min-w-max -translate-x-1/2 px-3 py-2 text-xs">
          <div className="font-semibold text-foreground">
            <span className="num">{id}</span> ·{" "}
            <span className="text-primary">
              {demoMode
                ? scoutStateLabel(missionState, areaSearch)
                : (telemetry.flightState ?? "Flying")}
            </span>
          </div>
          <div className="text-muted-foreground">
            Last contact{" "}
            <span className="num text-foreground">
              {lastContact.toLocaleTimeString("en-GB", { hour12: false })}
            </span>
          </div>
          <div className="text-muted-foreground">
            Signal <span className="text-foreground">{signalLabel(telemetry.signal)}</span>
          </div>
        </div>
      ) : (
        <MarkerLabel className="top-6">Scout</MarkerLabel>
      )}
    </DroneMarker>
  );
}

function Courier() {
  const { fleet } = useMission();
  const { palette } = useMap();
  const courier = fleet?.available ? fleet.courier : undefined;
  const base = fleet?.available ? fleet.base : undefined;
  const flying = courier !== undefined && courier.phase !== "AT_BASE";

  // Where it still has to go: each kit on board, then home.
  const routeAhead = useMemo<LatLng[]>(() => {
    if (!courier || !base || !flying) return [];
    return [courier, ...courier.stops.filter(isPending), base];
  }, [base, courier, flying]);

  // Where it has been on this sortie.
  const [trail, setTrail] = useState<LatLng[]>([]);
  const lat = courier?.lat;
  const lng = courier?.lng;
  useEffect(() => {
    if (lat === undefined || lng === undefined || !flying) {
      setTrail((current) => (current.length ? [] : current));
      return;
    }
    setTrail((current) => {
      const last = current.at(-1);
      if (last && last.lat === lat && last.lng === lng) return current;
      return [...current, { lat, lng }].slice(-120);
    });
  }, [flying, lat, lng]);

  if (!courier) return null;
  const nextStop = courier.stops.find(isPending);
  return (
    <>
      {trail.length > 1 && (
        <MapLine
          id="courier-trail"
          points={trail}
          color={palette.courier}
          width={4}
          opacity={0.45}
        />
      )}
      {routeAhead.length > 1 && (
        <MapLine
          id="courier-route"
          points={routeAhead}
          color={palette.courier}
          width={2.5}
          dash={[3, 2]}
          casing
        />
      )}
      {/* On the ground at base it is part of the base marker; it appears when it has work. */}
      {flying && (
        <DroneMarker
          pose={courier}
          color="var(--warning)"
          reportMs={COURIER_REPORT_MS}
          zIndex={7}
          title={`Courier ${courier.id} · ${COURIER_PHASE_LABEL[courier.phase]}`}
        >
          <div className="glass pointer-events-none absolute left-8 min-w-max -translate-y-1/2 px-2 py-1">
            <div className="text-xs font-semibold text-warning">
              Courier · {COURIER_PHASE_LABEL[courier.phase]}
            </div>
            <div className="num text-xs text-foreground">
              {courier.phase === "RETURNING"
                ? `Home in ${formatEta(courier.homeEtaSeconds)}`
                : !nextStop
                  ? courier.id
                  : courier.phase === "DROPPING"
                    ? `Over ${nextStop.targetId}`
                    : `→ ${nextStop.targetId} · ${formatEta(nextStop.etaSeconds ?? 0)}`}
            </div>
          </div>
        </DroneMarker>
      )}
    </>
  );
}

const isPending = (stop: { status: string }) =>
  stop.status === "ON_BOARD" || stop.status === "LOADING";

/** Scout outside the view: a chip on the edge of the free area, pointing at it. */
function ScoutEdgeChip({
  scout,
  padding,
  onFind,
}: {
  scout: Telemetry;
  padding: MapInsets;
  onFind: () => void;
}) {
  const { map } = useMap();
  useCameraTick();
  const { width, height } = map.getContainer().getBoundingClientRect();
  const { x, y } = map.project([scout.lng, scout.lat]);
  const margin = 28;
  const cx = Math.min(width - padding.right - margin, Math.max(padding.left + margin, x));
  const cy = Math.min(height - padding.bottom - margin, Math.max(padding.top + margin, y));
  if (Math.hypot(cx - x, cy - y) < margin) return null;
  const angle = (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
  return (
    <button
      type="button"
      onClick={onFind}
      className="glass absolute z-[8] flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 whitespace-nowrap px-2 py-1 text-xs font-medium"
      style={{ left: cx, top: cy }}
      title="The scout drone is outside the view. Click to follow it."
    >
      <svg
        viewBox="0 0 10 10"
        className="size-3"
        style={{ transform: `rotate(${angle + 90}deg)` }}
        aria-hidden
      >
        <polygon points="5,0 9,10 5,7.5 1,10" fill="currentColor" />
      </svg>
      Scout {formatKm(distanceMeters(scout, map.getCenter()))} away
    </button>
  );
}

/** A round distance, drawn to scale at the centre of the view. */
function ScaleBar({ left }: { left: number }) {
  const { map } = useMap();
  useCameraTick();
  const metresPerPx =
    (40_075_017 * Math.cos((map.getCenter().lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom());
  const meters =
    [2000, 1000, 500, 200, 100, 50, 20].find((step) => step / metresPerPx <= 110) ?? 10;
  return (
    <div
      className="glass absolute top-3 z-[2] px-2.5 py-1.5 text-xs font-medium"
      style={{ left: Math.max(12, left) }}
    >
      <div className="num mb-1 text-center">{formatKm(meters)}</div>
      <div
        className="h-1.5 border-x-2 border-b-2 border-foreground"
        style={{ width: meters / metresPerPx }}
      />
    </div>
  );
}

function formatKm(meters: number) {
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-block size-2.5 rounded-full" style={{ background: color }} />
      {label}
    </span>
  );
}

/** A kit that landed in the last few seconds sends ripples out from the drop point. */
function DropRipple({ target, now }: { target: VerifiedRescueTarget; now: number }) {
  if (target.status !== "DELIVERED" || !target.deliveredAt) return null;
  if (now - Date.parse(target.deliveredAt) > 7000) return null;
  return (
    <>
      <span className="drop-ripple" aria-hidden />
      <span className="drop-ripple [animation-delay:0.5s]" aria-hidden />
    </>
  );
}

function PersonPin({
  target,
  now,
  fleet,
}: {
  target: VerifiedRescueTarget;
  now: number;
  fleet: FleetState | null;
}) {
  const tone = personTone(target);
  const color = TONE_VAR[tone];
  return (
    <div className="absolute w-max -translate-x-1/2 -translate-y-1/2">
      <DropRipple target={target} now={now} />
      {tone === "danger" && (
        <span
          className="absolute -inset-2 animate-ping rounded-full border-2 opacity-60"
          style={{ borderColor: color }}
          aria-hidden
        />
      )}
      <Link
        to="/alerts"
        search={{ target: target.id }}
        className="relative block rounded-full"
        title={`${target.id} · ${needLabel(target)} · ${personStatus(target, fleet)}`}
      >
        <PersonAvatar target={target} size="md" />
      </Link>
      <div
        className="glass pointer-events-none absolute left-full top-1/2 ml-3 min-w-max -translate-y-1/2 px-2 py-1"
        style={{ borderColor: `color-mix(in oklab, ${color} 45%, transparent)` }}
      >
        <div className="num text-xs font-semibold text-foreground">{target.id}</div>
        <div className="text-xs font-medium" style={{ color }}>
          {needLabel(target)}
        </div>
        <div className="max-w-56 truncate text-xs text-muted-foreground">
          {personStatus(target, fleet)}
        </div>
      </div>
    </div>
  );
}

function GroupPin({
  members,
  now,
  onZoom,
}: {
  members: VerifiedRescueTarget[];
  now: number;
  onZoom: () => void;
}) {
  const waiting = members.filter((m) => personTone(m) === "danger").length;
  const onTheWay = members.filter((m) => personTone(m) === "courier").length;
  const helped = members.filter((m) => personTone(m) === "helped").length;
  const parts = [
    waiting ? `${waiting} waiting` : "",
    onTheWay ? `${onTheWay} ${onTheWay === 1 ? "kit" : "kits"} on the way` : "",
    helped ? `${helped} helped` : "",
  ].filter(Boolean);
  return (
    <div className="absolute w-max -translate-x-1/2 -translate-y-1/2">
      {members.map((m) => (
        <DropRipple key={m.id} target={m} now={now} />
      ))}
      {waiting > 0 && (
        <span
          className="absolute -inset-2 animate-ping rounded-full border-2 border-destructive opacity-50"
          aria-hidden
        />
      )}
      <button
        type="button"
        onClick={onZoom}
        className="relative flex -space-x-3 rounded-full"
        title={`${members.length} people close together. Click to zoom in.`}
        aria-label={`${members.length} people close together: ${members.map((m) => m.id).join(", ")}. Zoom in.`}
      >
        {members.slice(0, 3).map((m) => (
          <PersonAvatar key={m.id} target={m} size="md" />
        ))}
      </button>
      <div className="glass pointer-events-none absolute left-full top-1/2 ml-3 min-w-max -translate-y-1/2 px-2 py-1">
        <div className="text-xs font-semibold text-foreground">
          {members.length} people together
        </div>
        <div className="num text-xs text-muted-foreground">
          {members.map((m) => m.id).join(" · ")}
        </div>
        <div className="text-xs text-muted-foreground">{parts.join(" · ")}</div>
      </div>
    </div>
  );
}
