import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { distanceMeters, fitBounds, project } from "@/lib/geo";
import { Basemap } from "./basemap";

interface ReplayEvent {
  t: string;
  label: string;
  detail: string;
}

const REPLAY_SECONDS = 14;

/** Point at fraction `f` (0..1) of the path's length, plus the index of the leg it is on. */
function pointAlong(path: readonly [number, number][], cumulative: number[], f: number) {
  const total = cumulative[cumulative.length - 1] ?? 0;
  const target = f * total;
  for (let i = 1; i < path.length; i++) {
    if (cumulative[i]! >= target) {
      const legLength = cumulative[i]! - cumulative[i - 1]! || 1;
      const k = (target - cumulative[i - 1]!) / legLength;
      const [aLat, aLng] = path[i - 1]!;
      const [bLat, bLng] = path[i]!;
      return { lat: aLat + (bLat - aLat) * k, lng: aLng + (bLng - aLng) * k, leg: i };
    }
  }
  const [lat, lng] = path[path.length - 1] ?? [0, 0];
  return { lat, lng, leg: path.length - 1 };
}

/**
 * Replays a recorded sortie on the offline street map: the drone flies the path, the flown part
 * is drawn solid, and each logged event pops up as the drone reaches it.
 */
export function FlightReplay({
  path,
  events,
  recordId,
}: {
  path: readonly [number, number][];
  events: readonly ReplayEvent[];
  recordId: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [aspect, setAspect] = useState(1.6);
  const [progress, setProgress] = useState(0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      if (width > 0 && height > 0) setAspect(width / height);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Restart whenever another mission is selected.
  useEffect(() => {
    setProgress(0);
    setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, [recordId]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setProgress((p) => {
        const next = Math.min(1, p + dt / REPLAY_SECONDS);
        if (next >= 1) setPlaying(false);
        return next;
      });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  const bounds = useMemo(() => (path.length ? fitBounds(path, aspect) : undefined), [aspect, path]);
  const cumulative = useMemo(() => {
    const out = [0];
    for (let i = 1; i < path.length; i++) {
      const [aLat, aLng] = path[i - 1]!;
      const [bLat, bLng] = path[i]!;
      out.push(out[i - 1]! + distanceMeters({ lat: aLat, lng: aLng }, { lat: bLat, lng: bLng }));
    }
    return out;
  }, [path]);

  if (!bounds || path.length < 2)
    return (
      <div className="grid h-full place-items-center text-xs text-muted-foreground">
        No flight path recorded for this mission.
      </div>
    );

  const toXY = (lat: number, lng: number) => project(lat, lng, bounds);
  const drone = pointAlong(path, cumulative, progress);
  const droneXY = toXY(drone.lat, drone.lng);
  const ahead = drone.leg < path.length ? path[drone.leg]! : path[path.length - 1]!;
  const aheadXY = toXY(ahead[0], ahead[1]);
  const heading = (Math.atan2(aheadXY.y - droneXY.y, aheadXY.x - droneXY.x) * 180) / Math.PI + 90;

  const allPoints = path.map(([lat, lng]) => toXY(lat, lng));
  const flown = [...allPoints.slice(0, drone.leg), droneXY];
  const line = (pts: { x: number; y: number }[]) =>
    pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ");

  // Events are spread evenly along the flight, in logged order.
  const eventMarks = events.map((event, i) => {
    const f = events.length > 1 ? i / (events.length - 1) : 1;
    const at = pointAlong(path, cumulative, f);
    return { ...event, f, ...toXY(at.lat, at.lng) };
  });
  const current = [...eventMarks].reverse().find((e) => e.f <= progress + 1e-6);
  const km = ((cumulative[cumulative.length - 1] ?? 0) * progress) / 1000;

  return (
    <div ref={boxRef} className="relative size-full overflow-hidden bg-surface">
      <Basemap bounds={bounds} />
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full">
        <path
          d={line(allPoints)}
          fill="none"
          stroke="var(--primary)"
          strokeOpacity="0.35"
          strokeWidth="2"
          strokeDasharray="6 5"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={line(flown)}
          fill="none"
          stroke="var(--primary)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      {eventMarks.map((event) => (
        <div
          key={`${event.t}-${event.label}`}
          title={`${event.t} · ${event.label}`}
          className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-colors"
          style={{
            left: `${event.x}%`,
            top: `${event.y}%`,
            borderColor: event.f <= progress ? "var(--success)" : "var(--muted-foreground)",
            background: "var(--background)",
          }}
        />
      ))}

      <div
        className="absolute z-[2] -translate-x-1/2 -translate-y-1/2"
        style={{ left: `${droneXY.x}%`, top: `${droneXY.y}%` }}
        aria-label="Drone position"
      >
        <div className="absolute -inset-4 animate-ping rounded-full border border-primary/40" />
        <div
          className="relative grid size-6 place-items-center rounded-full border border-primary bg-background text-primary shadow-[0_0_16px_-2px_var(--primary)]"
          style={{ transform: `rotate(${heading}deg)` }}
        >
          <svg viewBox="0 0 10 10" className="size-3.5">
            <polygon points="5,0 9,10 5,7.5 1,10" fill="currentColor" />
          </svg>
        </div>
      </div>

      {current && (
        <div
          key={current.label + current.t}
          className="animate-[alert-in_250ms_ease-out] absolute left-3 top-3 z-[3] max-w-[70%] rounded-md border border-border bg-background/90 px-3 py-2 shadow-lg backdrop-blur-sm"
          aria-live="polite"
        >
          <div className="num text-[11px] text-muted-foreground">{current.t}</div>
          <div className="text-[13px] font-semibold">{current.label}</div>
          <div className="text-[12px] text-muted-foreground">{current.detail}</div>
        </div>
      )}

      <div className="absolute inset-x-3 bottom-6 z-[3] flex items-center gap-3 rounded-md border border-border bg-background/90 px-3 py-2 backdrop-blur-sm">
        <button
          type="button"
          onClick={() => {
            if (progress >= 1) setProgress(0);
            setPlaying((p) => !p);
          }}
          aria-label={playing ? "Pause replay" : "Play replay"}
          className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
        >
          {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
        </button>
        <button
          type="button"
          onClick={() => {
            setProgress(0);
            setPlaying(true);
          }}
          aria-label="Restart replay"
          className="grid size-8 shrink-0 place-items-center rounded-full border border-border text-muted-foreground hover:text-foreground"
        >
          <RotateCcw className="size-4" />
        </button>
        <input
          type="range"
          min={0}
          max={1000}
          value={Math.round(progress * 1000)}
          onChange={(event) => {
            setPlaying(false);
            setProgress(Number(event.target.value) / 1000);
          }}
          aria-label="Replay position"
          className="h-1 flex-1 cursor-pointer accent-[var(--primary)]"
        />
        <span className="num w-16 shrink-0 text-right text-[12px] text-foreground">
          {km.toFixed(2)} km
        </span>
      </div>
    </div>
  );
}
