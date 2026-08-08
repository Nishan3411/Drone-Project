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
