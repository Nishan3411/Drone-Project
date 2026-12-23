import { distanceMeters } from "../../lib/geo";
import type { Waypoint } from "../../lib/mission-types";

type LatLng = { lat: number; lng: number };

export interface RouteProgress {
  /** Metres from the start of the route to each waypoint. */
  markers: number[];
  totalM: number;
  flownM: number;
  /** Metres left along the route, ending at the last waypoint. */
  remainingM: number;
  /** 0..1 */
  fraction: number;
}

/** How far along the route a drone is, when it is flying towards `route[leg]`. */
export function routeProgress(route: readonly Waypoint[], leg: number, at: LatLng): RouteProgress {
  const markers: number[] = [];
  let totalM = 0;
  route.forEach((point, index) => {
    if (index > 0) totalM += distanceMeters(route[index - 1]!, point);
    markers.push(totalM);
  });
  const target = route[leg];
  if (!target) return { markers, totalM, flownM: totalM, remainingM: 0, fraction: 1 };
  const remainingM = Math.min(totalM, distanceMeters(at, target) + totalM - markers[leg]!);
  const flownM = totalM - remainingM;
  return { markers, totalM, flownM, remainingM, fraction: totalM ? flownM / totalM : 0 };
}

/** The route with each waypoint marked as passed, next, or still ahead. */
export function markWaypoints(route: readonly Waypoint[], leg: number): Waypoint[] {
  return route.map((point, index) => ({
    ...point,
    status: index < leg ? "COMPLETE" : index === leg ? "CURRENT" : "PENDING",
  }));
}

/** Short names for a route drawn on the map: Launch, WP1, WP2 … RTB. */
export function waypointLabels(route: readonly Waypoint[]): string[] {
  let n = 0;
  return route.map((point) =>
    point.kind === "HOME" ? "Launch" : point.kind === "RETURN" ? "RTB" : `WP${++n}`,
  );
}

export interface CameraOptics {
  /** How far below the horizon the camera looks. */
  tiltDeg: number;
  hFovDeg: number;
  vFovDeg: number;
}

export const SCOUT_CAMERA: CameraOptics = { tiltDeg: 50, hFovDeg: 60, vFovDeg: 40 };

/**
 * The patch of ground the camera sees, from its height and heading, on flat ground.
 * Corners: near left, far left, far right, near right.
 */
export function cameraFootprint(
  at: LatLng,
  altitude: number,
  heading: number,
  { tiltDeg, hFovDeg, vFovDeg }: CameraOptics = SCOUT_CAMERA,
): [LatLng, LatLng, LatLng, LatLng] {
  const rad = Math.PI / 180;
  const edge = (downDeg: number) => ({
    ahead: altitude / Math.tan(downDeg * rad),
    side: (altitude / Math.sin(downDeg * rad)) * Math.tan((hFovDeg / 2) * rad),
  });
  const near = edge(tiltDeg + vFovDeg / 2);
  const far = edge(tiltDeg - vFovDeg / 2);
  const sin = Math.sin(heading * rad);
  const cos = Math.cos(heading * rad);
  const point = (ahead: number, right: number): LatLng => ({
    lat: at.lat + (ahead * cos - right * sin) / 111_320,
    lng: at.lng + (ahead * sin + right * cos) / (111_320 * Math.cos(at.lat * rad)),
  });
  return [
    point(near.ahead, -near.side),
    point(far.ahead, -far.side),
    point(far.ahead, far.side),
    point(near.ahead, near.side),
  ];
}
