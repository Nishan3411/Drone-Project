import { pointInPolygon } from "./geofence";

export interface MissionWaypointInput {
  lat: number;
  lng: number;
  altitude: number;
}
const MAX_ALTITUDE_M = 120;
const MAX_ROUTE_DISTANCE_KM = 100;
const allowedRegion = [
  { lat: 6, lng: 68 },
  { lat: 38, lng: 68 },
  { lat: 38, lng: 98 },
  { lat: 6, lng: 98 },
];
const restrictedZones = [
  [
    { lat: 23.0, lng: 72.55 },
    { lat: 23.04, lng: 72.55 },
    { lat: 23.04, lng: 72.62 },
    { lat: 23.0, lng: 72.62 },
  ],
];

const distanceKm = (a: MissionWaypointInput, b: MissionWaypointInput) => {
  const rad = Math.PI / 180,
    dLat = (b.lat - a.lat) * rad,
    dLng = (b.lng - a.lng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};

export function validateMissionRoute(points: MissionWaypointInput[]) {
  if (points.length < 2 || points.length > 50)
    return {
      valid: false,
      code: "INVALID_WAYPOINT_COUNT",
      detail: "Route requires 2-50 waypoints.",
    };
  for (const point of points) {
    if (
      ![point.lat, point.lng, point.altitude].every(Number.isFinite) ||
      point.lat < -90 ||
      point.lat > 90 ||
      point.lng < -180 ||
      point.lng > 180
    )
      return {
        valid: false,
        code: "INVALID_COORDINATES",
        detail: "Waypoint coordinates are invalid.",
      };
    if (point.altitude <= 0 || point.altitude > MAX_ALTITUDE_M)
      return {
        valid: false,
        code: "ALTITUDE_VIOLATION",
        detail: `Altitude must be above 0 and at most ${MAX_ALTITUDE_M} m.`,
      };
    if (
      !pointInPolygon(point, allowedRegion) ||
      restrictedZones.some((zone) => pointInPolygon(point, zone))
    )
      return {
        valid: false,
        code: "GEOFENCE_VIOLATION",
        detail: "Route intersects the simulated restricted geofence.",
      };
  }
  let distance = 0;
  for (let i = 1; i < points.length; i++) distance += distanceKm(points[i - 1]!, points[i]!);
  if (distance > MAX_ROUTE_DISTANCE_KM)
    return {
      valid: false,
      code: "ROUTE_DISTANCE_EXCEEDED",
      detail: `Route distance ${distance.toFixed(2)} km exceeds ${MAX_ROUTE_DISTANCE_KM} km.`,
    };
  return {
    valid: true,
    code: "ROUTE_ACCEPTED",
    detail: "SIMULATED GEOFENCE VALIDATION",
    distanceKm: Number(distance.toFixed(3)),
  };
}
