export interface Coordinate {
  lat: number;
  lng: number;
}

export function pointInPolygon(point: Coordinate, polygon: Coordinate[]) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    const intersects =
      a.lat > point.lat !== b.lat > point.lat &&
      point.lng < ((b.lng - a.lng) * (point.lat - a.lat)) / (b.lat - a.lat) + a.lng;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function validateRoute(
  points: Coordinate[],
  allowedPolygon: Coordinate[],
  deniedPolygons: Coordinate[][],
) {
  return points.map((point) => ({
    point,
    allowed:
      pointInPolygon(point, allowedPolygon) &&
      !deniedPolygons.some((polygon) => pointInPolygon(point, polygon)),
  }));
}
