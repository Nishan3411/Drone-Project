import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  LocateFixed,
  Navigation as NavIcon,
  Package,
  Plane,
  User,
} from "lucide-react";
import { useMission } from "@/lib/mission-store";
import { useAuth } from "@/lib/auth-context";
import { deriveRescueWorkflow } from "@/domain/mission/rescue-workflow";
import { bearingDegrees, distanceMeters } from "@/lib/geo";
import type { FleetState } from "@/services/api/fleet-service";
import type { VerifiedRescueTarget } from "@/lib/mission-types";
import { cn } from "@/lib/utils";
import { rescueDetectionService } from "@/services/api/rescue-detection-service";
import { PersonAvatar } from "@/components/aegis/person";
import {
  TONE_TEXT,
  needIcon,
  needLabel,
  peopleInOrder,
  personStatus,
  personTone,
} from "@/components/aegis/person-status";

export const Route = createFileRoute("/responder")({
  head: () => ({
    meta: [
      { title: "Field responder — AeroGuard" },
      {
        name: "description",
        content:
          "Phone view for ground rescuers: direction and distance to the person, supply drone ETA and on-scene check-in.",
      },
    ],
  }),
  component: ResponderPage,
});

const CARDINALS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const cardinal = (deg: number) => CARDINALS[Math.round(deg / 45) % 8]!;
const ON_SCENE_KEY = "aeroguard.responder.on-scene";

function formatDistance(m: number) {
  return m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`;
}

/** What the person on the ground needs: where to go, how far, and when supplies arrive. */
function ResponderPage() {
  const { verifiedRescueTargets, alerts, telemetry, home, hydrateRescueWorkflow, fleet } =
    useMission();
  // A responder's phone is a separate device: pull rescue state from the server and keep it fresh.
  useEffect(() => {
    const refresh = () => void hydrateRescueWorkflow().catch(() => undefined);
    refresh();
    const id = window.setInterval(refresh, 4000);
    return () => window.clearInterval(id);
  }, [hydrateRescueWorkflow]);
  const { user } = useAuth();
  const { target: active } = useMemo(
    () => deriveRescueWorkflow(verifiedRescueTargets, alerts),
    [alerts, verifiedRescueTargets],
  );
  // Everyone still waiting, then whoever was helped: a responder can pick any of them.
  const people = useMemo(() => peopleInOrder(verifiedRescueTargets).all, [verifiedRescueTargets]);
  const [chosenId, setChosenId] = useState<string>();
  const target = people.find((person) => person.id === chosenId) ?? active;
  const [me, setMe] = useState<{ lat: number; lng: number; accuracy: number }>();
  const [geoError, setGeoError] = useState<string>();
  const [watching, setWatching] = useState(false);
  const [onScene, setOnScene] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [reportError, setReportError] = useState<string>();

  useEffect(() => setOnScene(window.sessionStorage.getItem(ON_SCENE_KEY)), []);

  useEffect(() => {
    if (!watching) return;
    if (!("geolocation" in navigator)) {
      setGeoError("This device cannot share its location.");
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (pos) =>
        setMe({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        }),
      (error) =>
        setGeoError(
          error.code === error.PERMISSION_DENIED
            ? "Location permission was denied. Showing distance from Base Alpha."
            : "Location is unavailable. Showing distance from Base Alpha.",
        ),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [watching]);

  const origin = me ?? home;
  const originLabel = me ? `your position (±${Math.round(me.accuracy)} m)` : "Base Alpha";
  const reached = !!target && onScene === target.id;

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-3 bg-background p-4 pb-8">
      <header className="flex items-center gap-3">
        <Link
          to="/dashboard"
          aria-label="Back to console"
          className="grid size-9 place-items-center rounded-full border border-border text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
        </Link>
        <img src="/brand/aeroguard-icon.png" alt="" className="size-8" />
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-lg font-bold leading-tight">Field responder</h1>
          <div className="truncate text-xs text-muted-foreground">
            {user?.displayName ?? "Responder"} · AeroGuard
          </div>
        </div>
      </header>

      {people.length > 1 && (
        <nav aria-label="People to reach" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {people.map((person) => (
            <button
              key={person.id}
              type="button"
              aria-pressed={person.id === target?.id}
              onClick={() => setChosenId(person.id)}
              className={cn(
                "flex shrink-0 items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-sm transition-colors",
                person.id === target?.id
                  ? "border-primary bg-primary/10 text-foreground"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              <PersonAvatar target={person} size="sm" />
              <span className="num font-medium">{person.id}</span>
            </button>
          ))}
        </nav>
      )}

      {!target ? (
        <section className="panel grid place-items-center gap-2 px-6 py-14 text-center">
          <User className="size-10 text-muted-foreground" />
          <div className="text-lg font-semibold">No active rescue</div>
          <p className="text-sm text-muted-foreground">
            When the control room confirms a person, their location and directions appear here.
          </p>
        </section>
      ) : (
        <ResponderTarget
          target={target}
          origin={origin}
          originLabel={originLabel}
          telemetry={telemetry}
          fleet={fleet}
          reached={reached}
          sending={sending}
          onReached={() => {
            setSending(true);
            setReportError(undefined);
            rescueDetectionService
              .reportOnScene(target.detectionId, target.id, user?.displayName)
              .then(() => {
                window.sessionStorage.setItem(ON_SCENE_KEY, target.id);
                setOnScene(target.id);
                return hydrateRescueWorkflow();
              })
              .catch(() => setReportError("Could not reach the control room. Try again."))
              .finally(() => setSending(false));
          }}
        />
      )}

      {target && !me && (
        <button
          type="button"
          onClick={() => {
            setGeoError(undefined);
            setWatching(true);
          }}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-border py-3 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <LocateFixed className="size-4" /> Use my location
        </button>
      )}
      {reportError && (
        <p role="alert" className="text-center text-sm text-destructive">
          {reportError}
        </p>
      )}
      {geoError && <p className="text-center text-xs text-warning">{geoError}</p>}
    </main>
  );
}

const HEADLINE = {
  danger: "Needs help now",
  courier: "Supplies on the way",
  helped: "Supplies delivered: go to the person",
  stopped: "Rescue stopped",
} as const;

function ResponderTarget({
  target,
  origin,
  originLabel,
  telemetry,
  fleet,
  reached,
  sending,
  onReached,
}: {
  fleet: FleetState | null;
  target: VerifiedRescueTarget;
  origin: { lat: number; lng: number };
  originLabel: string;
  telemetry: { lat: number; lng: number; speed: number };
  reached: boolean;
  sending: boolean;
  onReached: () => void;
}) {
  const distance = distanceMeters(origin, target);
  const bearing = bearingDegrees(origin, target);
  const droneDistance = distanceMeters(telemetry, target);
  const dispatched = target.status === "DISPATCHED";
  const etaMin = dispatched && telemetry.speed > 0.5 ? droneDistance / telemetry.speed / 60 : null;
  const tone = personTone(target);
  const NeedIcon = needIcon(target);
  const groupSize = target.assessment?.groupSize ?? 1;

  return (
    <>
      <section className="panel flex items-center gap-4 px-4 py-4">
        <PersonAvatar target={target} size="xl" />
        <div className="min-w-0">
          <div className={cn("text-sm font-semibold", TONE_TEXT[tone])}>{HEADLINE[tone]}</div>
          <div className="num text-2xl font-semibold leading-tight">{target.id}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-sm">
            <NeedIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="truncate">
              {needLabel(target)}
              {groupSize > 1 ? ` · ${groupSize} people together` : ""}
            </span>
          </div>
          <div className="num mt-0.5 text-xs text-muted-foreground">
            {target.lat.toFixed(5)}, {target.lng.toFixed(5)}
            {target.simulatedLocation ? " (simulated)" : ""}
          </div>
        </div>
      </section>
      {target.photo && (
        <p className="-mt-1 px-1 text-xs text-muted-foreground">
          Photo cropped from the scout drone&apos;s video when the operator confirmed this person.
        </p>
      )}

      <section className="panel flex flex-col items-center gap-2 px-4 py-6" aria-label="Direction">
        <div className="relative grid size-52 place-items-center rounded-full border border-border bg-surface">
          {["N", "E", "S", "W"].map((c, i) => (
            <span
              key={c}
              className="absolute text-xs font-bold text-muted-foreground"
              style={{
                top: i === 0 ? 8 : i === 2 ? undefined : "50%",
                bottom: i === 2 ? 8 : undefined,
                left: i === 3 ? 10 : i === 1 ? undefined : "50%",
                right: i === 1 ? 10 : undefined,
                transform: i % 2 === 0 ? "translateX(-50%)" : "translateY(-50%)",
              }}
            >
              {c}
            </span>
          ))}
          <NavIcon
            className="size-20 fill-primary text-primary transition-transform duration-700"
            style={{ transform: `rotate(${bearing - 45}deg)` }}
            aria-hidden
          />
        </div>
        <div className="num text-4xl font-bold">{formatDistance(distance)}</div>
        <div className="text-sm text-muted-foreground">
          {Math.round(bearing)}° {cardinal(bearing)} from {originLabel} · north up
        </div>
        <a
          href={`https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}`}
          target="_blank"
          rel="noreferrer"
          className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-3 text-base font-semibold text-primary-foreground hover:bg-primary/90"
        >
          <NavIcon className="size-5" /> Navigate in Google Maps
        </a>
      </section>

      <section className="panel grid grid-cols-2 gap-3 px-4 py-3">
        <div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Plane className="size-3.5" /> Supply drone
          </div>
          <div className="text-base font-semibold">
            {dispatched && !fleet?.available && etaMin !== null
              ? `Arriving in ${etaMin.toFixed(1)} min`
              : personStatus(target, fleet)}
          </div>
        </div>
        <div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Package className="size-3.5" /> Payload
          </div>
          <div className="text-base font-semibold">
            {target.payloadName
              ? `${target.quantity ? `${target.quantity}× ` : ""}${target.payloadName}`
              : "Not planned yet"}
          </div>
        </div>
      </section>

      <button
        type="button"
        disabled={reached || sending}
        onClick={onReached}
        className={cn(
          "inline-flex items-center justify-center gap-2 rounded-lg py-4 text-lg font-bold",
          reached
            ? "border border-success/50 bg-success/10 text-success"
            : "bg-success text-success-foreground hover:bg-success/90",
        )}
      >
        <CheckCircle2 className="size-6" />
        {reached
          ? "On scene — control room notified"
          : sending
            ? "Notifying control room…"
            : "I have reached the person"}
      </button>
    </>
  );
}
