export interface MapBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export const MAP_BOUNDS: MapBounds = {
  minLat: 23.008,
  maxLat: 23.032,
  minLng: 72.5535,
  maxLng: 72.581,
};

/** Project lat/lng into a 0..100 viewBox space (y inverted). */
export function project(lat: number, lng: number, bounds: MapBounds = MAP_BOUNDS) {
  const x = ((lng - bounds.minLng) / (bounds.maxLng - bounds.minLng)) * 100;
  const y = (1 - (lat - bounds.minLat) / (bounds.maxLat - bounds.minLat)) * 100;
  return { x, y };
}

export function pathFrom(points: { lat: number; lng: number }[], bounds: MapBounds = MAP_BOUNDS) {
  return points
    .map((p, i) => {
      const { x, y } = project(p.lat, p.lng, bounds);
      return `${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(" ");
}

export function polygonFrom(points: [number, number][], bounds: MapBounds = MAP_BOUNDS) {
  return points
    .map(([lat, lng]) => {
      const { x, y } = project(lat, lng, bounds);
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(" ");
}

export function fmtCoord(lat: number, lng: number) {
  return `${lat.toFixed(4)}° N, ${lng.toFixed(4)}° E`;
}

/** Area covered by the bundled offline basemap (public/maps/mission-area.svg, OSM data). */
export const BASEMAP_BOUNDS: MapBounds = {
  minLat: 23.004,
  maxLat: 23.036,
  minLng: 72.549,
  maxLng: 72.586,
};

/** Zooms bounds around a centre point; factor 2 shows half the span. */
export function zoomBounds(
  bounds: MapBounds,
  factor: number,
  center?: { lat: number; lng: number },
): MapBounds {
  const lat = center?.lat ?? (bounds.minLat + bounds.maxLat) / 2;
  const lng = center?.lng ?? (bounds.minLng + bounds.maxLng) / 2;
  const halfLat = (bounds.maxLat - bounds.minLat) / 2 / factor;
  const halfLng = (bounds.maxLng - bounds.minLng) / 2 / factor;
  return {
    minLat: lat - halfLat,
    maxLat: lat + halfLat,
    minLng: lng - halfLng,
    maxLng: lng + halfLng,
  };
}

/**
 * Bounds that contain every point with padding and match the viewport's aspect ratio, so the
 * map is not stretched. `aspect` is width / height in pixels.
 */
export function fitBounds(
  points: readonly [number, number][],
  aspect: number,
  paddingRatio = 0.18,
  minSpanMeters = 600,
): MapBounds {
  const lats = points.map(([lat]) => lat);
  const lngs = points.map(([, lng]) => lng);
  const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const midLng = (Math.min(...lngs) + Math.max(...lngs)) / 2;
  const cos = Math.cos((midLat * Math.PI) / 180);
  // Work in metres so the aspect ratio is honest.
  const heightM = Math.max(
    (Math.max(...lats) - Math.min(...lats)) * 111_320,
    minSpanMeters / aspect,
  );
  const widthM = Math.max((Math.max(...lngs) - Math.min(...lngs)) * 111_320 * cos, minSpanMeters);
  let w = widthM * (1 + paddingRatio * 2);
  let h = heightM * (1 + paddingRatio * 2);
  if (w / h > aspect) h = w / aspect;
  else w = h * aspect;
  const halfLat = h / 2 / 111_320;
  const halfLng = w / 2 / (111_320 * cos);
  return {
    minLat: midLat - halfLat,
    maxLat: midLat + halfLat,
    minLng: midLng - halfLng,
    maxLng: midLng + halfLng,
  };
}

/** Distance in metres between two points (haversine). */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6_371_000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** Initial compass bearing in degrees (0 = north) from a to b. */
export function bearingDegrees(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const φ1 = (a.lat * Math.PI) / 180;
  const φ2 = (b.lat * Math.PI) / 180;
  const Δλ = ((b.lng - a.lng) * Math.PI) / 180;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
