import { distanceMeters } from "../../lib/geo";
import type { Waypoint } from "../../lib/mission-types";
import { SCOUT_CAMERA, cameraFootprint } from "./flight-route";

type LatLng = { lat: number; lng: number };
type Corner = readonly [lat: number, lng: number];
/** Metres east and north of the base. */
type Point = { x: number; y: number };
type Rect = { minX: number; maxX: number; minY: number; maxY: number };

/** Room left to the edge of the area, so a wide turn at the end of a lane stays inside it. */
const EDGE_M = 80;
/** Room left around the no-fly zone. */
const NO_FLY_MARGIN_M = 70;
/** Neighbouring lanes see a strip twice, so nothing is missed between them. */
const LANE_OVERLAP = 0.1;
const MIN_LANE_M = 120;
const CELL_M = 40;
/** Lower than this the camera is not searching: the drone is taking off or landing. */
const MIN_SEARCH_HEIGHT_M = 40;

const rad = Math.PI / 180;

function flatten(origin: LatLng) {
  const perLng = 111_320 * Math.cos(origin.lat * rad);
  return {
    to: ({ lat, lng }: LatLng): Point => ({
      x: (lng - origin.lng) * perLng,
      y: (lat - origin.lat) * 111_320,
    }),
    from: ({ x, y }: Point): LatLng => ({
      lat: origin.lat + y / 111_320,
      lng: origin.lng + x / perLng,
    }),
  };
}

function inside(polygon: readonly Point[], { x, y }: Point) {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

/** Where a west–east line at this height enters and leaves the area. */
function span(polygon: readonly Point[], y: number): [number, number] | null {
  const xs: number[] = [];
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length]!;
    if (a.y > y !== b.y > y) xs.push(((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x);
  });
  return xs.length < 2 ? null : [Math.min(...xs), Math.max(...xs)];
}

/** Does the straight line from a to b pass through the inside of the box? */
function crosses(a: Point, b: Point, box: Rect) {
  let enter = 0;
  let leave = 1;
  for (const [from, delta, min, max] of [
    [a.x, b.x - a.x, box.minX + 1, box.maxX - 1],
    [a.y, b.y - a.y, box.minY + 1, box.maxY - 1],
  ] as const) {
    if (delta === 0) {
      if (from <= min || from >= max) return false;
      continue;
    }
    const t1 = (min - from) / delta;
    const t2 = (max - from) / delta;
    enter = Math.max(enter, Math.min(t1, t2));
    leave = Math.min(leave, Math.max(t1, t2));
  }
  return enter < leave;
}

/** The shortest way from a to b that goes around the box, without a itself. */
function around(a: Point, b: Point, box: Rect | null): Point[] {
  if (!box || !crosses(a, b, box)) return [b];
  const corners: Point[] = [
    { x: box.minX, y: box.minY },
    { x: box.maxX, y: box.minY },
    { x: box.maxX, y: box.maxY },
    { x: box.minX, y: box.maxY },
  ];
  const ways: Point[][] = corners.flatMap((corner, i) => [
    [corner, b],
    [corner, corners[(i + 1) % 4]!, b],
    [corner, corners[(i + 3) % 4]!, b],
  ]);
  const length = (way: Point[]) =>
    way.reduce(
      (sum, p, i) => sum + Math.hypot(p.x - (way[i - 1] ?? a).x, p.y - (way[i - 1] ?? a).y),
      0,
    );
  const clear = ways.filter((way) => way.every((p, i) => !crosses(way[i - 1] ?? a, p, box)));
  return clear.sort((p, q) => length(p) - length(q))[0] ?? [b];
}

export interface SearchPlan {
  /** Launch, every turning point, and the return to base. */
  route: Waypoint[];
  lanes: number;
  /** The lane (from 1) flown on the way to each point of the route. */
  laneOf: number[];
  distanceM: number;
  /** Squares of ground to look at. The no-fly zone is not among them. */
  cells: { centers: LatLng[]; row: number[]; col: number[] };
  /** The way between two places, avoiding the no-fly zone. */
  path: (from: LatLng, to: LatLng) => LatLng[];
  corner: (col: number, row: number) => LatLng;
}

/**
 * Plans a back-and-forth search of a whole area, like mowing a lawn: west–east lanes, spaced by
 * how much ground the camera sees from this height, going around the no-fly zone. Works for any
 * convex area anywhere.
 */
export function planAreaSearch({
  home,
  area,
  noFlyZone,
  altitude,
}: {
  home: LatLng;
  area: readonly Corner[];
  noFlyZone: readonly Corner[];
  altitude: number;
}): SearchPlan {
  const flat = flatten(home);
  const polygon = area.map(([lat, lng]) => flat.to({ lat, lng }));
  const forbidden = noFlyZone.map(([lat, lng]) => flat.to({ lat, lng }));
  const box: Rect | null = forbidden.length
    ? {
        minX: Math.min(...forbidden.map((p) => p.x)) - NO_FLY_MARGIN_M,
        maxX: Math.max(...forbidden.map((p) => p.x)) + NO_FLY_MARGIN_M,
        minY: Math.min(...forbidden.map((p) => p.y)) - NO_FLY_MARGIN_M,
        maxY: Math.max(...forbidden.map((p) => p.y)) + NO_FLY_MARGIN_M,
      }
    : null;

  const seenWidth =
    2 *
    (altitude / Math.sin(SCOUT_CAMERA.tiltDeg * rad)) *
    Math.tan((SCOUT_CAMERA.hFovDeg / 2) * rad);
  const ys = polygon.map((p) => p.y);
  const south = Math.min(...ys) + EDGE_M;
  const north = Math.max(...ys) - EDGE_M;
  const gaps = Math.max(1, Math.ceil((north - south) / (seenWidth * (1 - LANE_OVERLAP))));

  const points: { at: Point; lane: number }[] = [];
  let lanes = 0;
  for (let i = 0; i <= gaps; i++) {
    const y = south + ((north - south) * i) / gaps;
    // The edges may slope, so keep clear of them just above and below the lane too.
    const spans = [y - EDGE_M + 1, y, y + EDGE_M - 1].map((at) => span(polygon, at));
    if (spans.some((s) => !s)) continue;
    const west = Math.max(...spans.map((s) => s![0])) + EDGE_M;
    const east = Math.min(...spans.map((s) => s![1])) - EDGE_M;
    if (east - west < MIN_LANE_M) continue;
    let pieces: [number, number][] = [[west, east]];
    if (box && y > box.minY && y < box.maxY && west < box.maxX && east > box.minX)
      pieces = (
        [
          [west, box.minX],
          [box.maxX, east],
        ] as [number, number][]
      ).filter(([from, to]) => to - from > 1);
    if (!pieces.length) continue;
    lanes += 1;
    const stops = pieces.flat();
    if (lanes % 2 === 0) stops.reverse();
    for (const x of stops) {
      const last = points.at(-1)?.at ?? { x: 0, y: 0 };
      for (const at of around(last, { x, y }, box)) points.push({ at, lane: lanes });
    }
  }

  const route: Waypoint[] = [
    { id: "SEARCH-HOME", name: "Launch", ...home, altitude: 0, status: "COMPLETE", kind: "HOME" },
    ...points.map(({ at, lane }, i): Waypoint => ({
      id: `SEARCH-${i + 1}`,
      name: `Lane ${lane}`,
      ...flat.from(at),
      altitude,
      status: "PENDING",
      kind: "WAYPOINT",
    })),
    { id: "SEARCH-RTB", name: "Base", ...home, altitude: 0, status: "PENDING", kind: "RETURN" },
  ];

  const minX = Math.min(...polygon.map((p) => p.x));
  const minY = Math.min(...ys);
  const cells: SearchPlan["cells"] = { centers: [], row: [], col: [] };
  for (let row = 0; minY + row * CELL_M < Math.max(...ys); row++)
    for (let col = 0; minX + col * CELL_M < Math.max(...polygon.map((p) => p.x)); col++) {
      const center = { x: minX + (col + 0.5) * CELL_M, y: minY + (row + 0.5) * CELL_M };
      if (!inside(polygon, center) || inside(forbidden, center)) continue;
      cells.centers.push(flat.from(center));
      cells.row.push(row);
      cells.col.push(col);
    }

  return {
    route,
    lanes,
    laneOf: [0, ...points.map((p) => p.lane), lanes],
    distanceM: route.reduce(
      (sum, point, i) => (i ? sum + distanceMeters(route[i - 1]!, point) : 0),
      0,
    ),
    cells,
    path: (from, to) => around(flat.to(from), flat.to(to), box).map(flat.from),
    corner: (col, row) => flat.from({ x: minX + col * CELL_M, y: minY + row * CELL_M }),
  };
}

/** Marks the squares the camera sees from here. Returns how many of them are new. */
export function lookDown(
  { cells }: SearchPlan,
  seen: Uint8Array,
  drone: LatLng & { altitude: number; heading: number },
) {
  if (drone.altitude < MIN_SEARCH_HEIGHT_M) return 0;
  const ground = cameraFootprint(drone, drone.altitude, drone.heading).map((p) => ({
    x: p.lng,
    y: p.lat,
  }));
  const minX = Math.min(...ground.map((p) => p.x));
  const maxX = Math.max(...ground.map((p) => p.x));
  const minY = Math.min(...ground.map((p) => p.y));
  const maxY = Math.max(...ground.map((p) => p.y));
  let added = 0;
  cells.centers.forEach(({ lat, lng }, i) => {
    if (seen[i] || lng < minX || lng > maxX || lat < minY || lat > maxY) return;
    if (!inside(ground, { x: lng, y: lat })) return;
    seen[i] = 1;
    added += 1;
  });
  return added;
}

/** The searched ground as closed rings of [lng, lat], one per unbroken run of squares in a row. */
export function searchedStrips({ cells, corner }: SearchPlan, seen: Uint8Array) {
  const strips: [number, number][][] = [];
  let start = -1;
  for (let i = 0; i < seen.length; i++) {
    if (!seen[i]) continue;
    if (start < 0) start = i;
    const next = i + 1;
    if (
      next < seen.length &&
      seen[next] &&
      cells.row[next] === cells.row[i] &&
      cells.col[next] === cells.col[i]! + 1
    )
      continue;
    const row = cells.row[i]!;
    const from = cells.col[start]!;
    const to = cells.col[i]! + 1;
    strips.push(
      [
        corner(from, row),
        corner(to, row),
        corner(to, row + 1),
        corner(from, row + 1),
        corner(from, row),
      ].map((p): [number, number] => [p.lng, p.lat]),
    );
    start = -1;
  }
  return strips;
}
