import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type * as MapLibre from "maplibre-gl";
import { cameraFootprint } from "@/domain/telemetry/flight-route";
import { MapMarker, useMap, type LatLng } from "./map-canvas";

interface Pose extends LatLng {
  altitude: number;
  heading: number;
}

/** Keeps a very low camera from throwing the drone off the top of the screen. */
const MAX_LIFT_PX = 150;

/** How far above its ground point a drone at this height appears, at the current camera angle. */
function liftPx(map: MapLibre.Map, { lat, altitude }: Pose) {
  const metresPerPx = (40_075_017 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom());
  return Math.min(
    MAX_LIFT_PX,
    (altitude / metresPerPx) * Math.sin((map.getPitch() * Math.PI) / 180),
  );
}

/** Slides from one position report to the next, so a drone reporting once a second still glides. */
function useGlide(target: Pose, durationMs: number) {
  const [pose, setPose] = useState(target);
  const current = useRef(target);
  const { lat, lng, altitude, heading } = target;
  useEffect(() => {
    const from = current.current;
    const to = { lat, lng, altitude, heading };
    const far = Math.abs(to.lat - from.lat) + Math.abs(to.lng - from.lng) > 0.004;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (far || still) {
      current.current = to;
      setPose(to);
      return;
    }
    const turn = ((to.heading - from.heading + 540) % 360) - 180;
    const started = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min(1, Math.max(0, (now - started) / durationMs));
      current.current = {
        lat: from.lat + (to.lat - from.lat) * t,
        lng: from.lng + (to.lng - from.lng) * t,
        altitude: from.altitude + (to.altitude - from.altitude) * t,
        heading: from.heading + turn * t,
      };
      setPose(current.current);
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [altitude, durationMs, heading, lat, lng]);
  return pose;
}

/**
 * A drone in the air: its icon floats at its real height over the ground point it is above, and
 * turns with its heading. In the flat view it sits right on that point.
 */
export function DroneMarker({
  pose: target,
  color,
  reportMs,
  showCamera = false,
  zIndex,
  title,
  children,
}: {
  pose: Pose;
  color: string;
  /** Time between position reports. */
  reportMs: number;
  /** Draw what the camera sees on the ground. */
  showCamera?: boolean;
  zIndex: number;
  title: string;
  children?: ReactNode;
}) {
  const { map } = useMap();
  const pose = useGlide(target, reportMs);
  const latest = useRef(pose);
  latest.current = pose;
  const bodyRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const place = () => {
      const body = bodyRef.current;
      if (!body) return;
      body.style.setProperty("--lift", `${liftPx(map, latest.current)}px`);
      body.style.setProperty("--tilt", `${map.getPitch()}deg`);
      body.style.setProperty("--yaw", `${latest.current.heading - map.getBearing()}deg`);
    };
    place();
    map.on("move", place);
    return () => void map.off("move", place);
  }, [map, pose]);

  return (
    <>
      {showCamera && pose.altitude > 5 && <CameraCone pose={pose} color={color} />}
      <MapMarker lat={pose.lat} lng={pose.lng} zIndex={zIndex}>
        <div ref={bodyRef} className="relative" style={{ color }}>
          <span className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current opacity-70" />
          <span className="absolute bottom-0 w-px -translate-x-1/2 border-l border-dashed border-current opacity-80 [height:var(--lift)]" />
          <div className="absolute [transform:translateY(calc(-1*var(--lift)))]">
            <div
              title={title}
              className="absolute size-11 -translate-x-1/2 -translate-y-1/2 drop-shadow-[0_2px_4px_rgb(0_0_0/0.6)]"
            >
              <Quadcopter />
            </div>
            {children}
          </div>
        </div>
      </MapMarker>
    </>
  );
}

function Quadcopter() {
  return (
    <svg
      viewBox="-22 -22 44 44"
      className="size-full [transform:rotateX(var(--tilt))_rotateZ(var(--yaw))]"
      aria-hidden
    >
      <g stroke="currentColor" strokeWidth="3" strokeLinecap="round">
        <path d="M-11 -11 L11 11 M11 -11 L-11 11" />
      </g>
      {[
        [-12, -12],
        [12, -12],
        [12, 12],
        [-12, 12],
      ].map(([x, y]) => (
        <circle
          key={`${x},${y}`}
          cx={x}
          cy={y}
          r="7"
          fill="var(--card)"
          fillOpacity="0.85"
          stroke="currentColor"
          strokeWidth="2"
        />
      ))}
      <rect x="-5" y="-7" width="10" height="14" rx="4" fill="currentColor" />
      <path d="M0 -21 L4.5 -12 L-4.5 -12 Z" fill="currentColor" stroke="var(--card)" />
    </svg>
  );
}

/** The camera's view: rays from the drone down to the patch of ground it covers. */
function CameraCone({ pose, color }: { pose: Pose; color: string }) {
  const { map } = useMap();
  const [layer] = useState(() => document.createElement("div"));
  const groundRef = useRef<SVGPolygonElement>(null);
  const raysRef = useRef<SVGPathElement>(null);
  const latest = useRef(pose);
  latest.current = pose;

  useLayoutEffect(() => {
    layer.className = "pointer-events-none absolute inset-0";
    map.getCanvas().after(layer);
    return () => layer.remove();
  }, [layer, map]);

  useLayoutEffect(() => {
    const draw = () => {
      const at = latest.current;
      const corners = cameraFootprint(at, at.altitude, at.heading).map((p) =>
        map.project([p.lng, p.lat]),
      );
      const below = map.project([at.lng, at.lat]);
      const eye = `${below.x.toFixed(1)} ${(below.y - liftPx(map, at)).toFixed(1)}`;
      const xy = corners.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`);
      groundRef.current?.setAttribute("points", xy.join(" "));
      raysRef.current?.setAttribute(
        "d",
        xy.map((p, i) => `M${eye} L${p} L${xy[(i + 1) % xy.length]} Z`).join(" "),
      );
    };
    draw();
    map.on("move", draw);
    return () => void map.off("move", draw);
  }, [map, pose]);

  return createPortal(
    <svg className="size-full" aria-hidden>
      <path ref={raysRef} fill={color} fillOpacity="0.1" stroke={color} strokeOpacity="0.35" />
      <polygon ref={groundRef} fill={color} fillOpacity="0.2" stroke={color} strokeWidth="1.5" />
    </svg>,
    layer,
  );
}
