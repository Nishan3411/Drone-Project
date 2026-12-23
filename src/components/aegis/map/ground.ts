import type { FeatureCollection, Polygon } from "geojson";
import type { RasterSourceSpecification } from "maplibre-gl";
import { runtimeConfig } from "@/config/runtime";
import { BASEMAP_BOUNDS } from "@/lib/geo";

/** Pixels per side of the offline street map: about 0.9 m each, sharp to street level. */
const STREET_PX = 4096;
const SVG_UNITS = 1000;
/** The fill the offline map file uses for buildings. */
const BUILDING_FILL = "#1a2331";

/** Satellite photos, when a MapTiler key (or another tile server) is set in .env. */
export const satelliteSource: RasterSourceSpecification | undefined = runtimeConfig.satelliteTileUrl
  ? {
      type: "raster",
      tiles: [runtimeConfig.satelliteTileUrl],
      tileSize: 256,
      maxzoom: 19,
      attribution: runtimeConfig.satelliteAttribution ?? "",
    }
  : runtimeConfig.maptilerKey
    ? {
        type: "raster",
        url: `https://api.maptiler.com/tiles/satellite-v2/tiles.json?key=${encodeURIComponent(runtimeConfig.maptilerKey)}`,
        tileSize: 512,
      }
    : undefined;

export const satelliteIsMapTiler = Boolean(
  runtimeConfig.maptilerKey && !runtimeConfig.satelliteTileUrl,
);

/** Corners of the offline map as [lng, lat]: top left, top right, bottom right, bottom left. */
export const STREET_CORNERS: [
  [number, number],
  [number, number],
  [number, number],
  [number, number],
] = [
  [BASEMAP_BOUNDS.minLng, BASEMAP_BOUNDS.maxLat],
  [BASEMAP_BOUNDS.maxLng, BASEMAP_BOUNDS.maxLat],
  [BASEMAP_BOUNDS.maxLng, BASEMAP_BOUNDS.minLat],
  [BASEMAP_BOUNDS.minLng, BASEMAP_BOUNDS.minLat],
];

type Buildings = FeatureCollection<Polygon, { height: number }>;

export interface OfflineGround {
  streets: HTMLCanvasElement;
  buildings: Buildings;
}

/** Draws the bundled SVG once, large, so the map engine can use it as a ground texture. */
async function drawStreets(svg: string) {
  // The file has only a viewBox; without a size some browsers refuse to draw it on a canvas.
  const sized = svg.replace("<svg ", `<svg width="${STREET_PX}" height="${STREET_PX}" `);
  const url = URL.createObjectURL(new Blob([sized], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = STREET_PX;
    canvas.height = STREET_PX;
    canvas.getContext("2d")!.drawImage(image, 0, 0, STREET_PX, STREET_PX);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Building outlines from the same file. It has no heights, so bigger footprints are drawn taller:
 * enough to read the streets in 3D, not a survey.
 */
export function readBuildings(svg: string): Buildings {
  const path = svg.match(new RegExp(`<path fill="${BUILDING_FILL}"[^>]* d="([^"]+)"`))?.[1] ?? "";
  const lngPerUnit = (BASEMAP_BOUNDS.maxLng - BASEMAP_BOUNDS.minLng) / SVG_UNITS;
  const latPerUnit = (BASEMAP_BOUNDS.maxLat - BASEMAP_BOUNDS.minLat) / SVG_UNITS;
  const features: Buildings["features"] = [];
  for (const outline of path.split("M").slice(1)) {
    const points = outline
      .replace("Z", "")
      .split("L")
      .map(
        (pair) =>
          pair
            .trim()
            .split(/[\s,]+/)
            .map(Number) as [number, number],
      );
    if (points.length < 4) continue;
    const area = Math.abs(
      points.reduce((sum, [x, y], i) => {
        const [nx, ny] = points[(i + 1) % points.length]!;
        return sum + x * ny - nx * y;
      }, 0) / 2,
    );
    // One unit is about 3.7 m on each side.
    const height = Math.min(26, 5 + Math.sqrt(area * 13.7) * 0.3);
    const ring = points.map(([x, y]) => [
      BASEMAP_BOUNDS.minLng + x * lngPerUnit,
      BASEMAP_BOUNDS.maxLat - y * latPerUnit,
    ]);
    ring.push(ring[0]!);
    features.push({
      type: "Feature",
      properties: { height },
      geometry: { type: "Polygon", coordinates: [ring] },
    });
  }
  return { type: "FeatureCollection", features };
}

let offlineGround: Promise<OfflineGround> | undefined;

/** Loaded once and shared by every map in the console. */
export function loadOfflineGround() {
  offlineGround ??= (async () => {
    const response = await fetch(`${import.meta.env.BASE_URL}maps/mission-area.svg`);
    if (!response.ok) throw new Error(`Offline map: HTTP ${response.status}`);
    const svg = await response.text();
    return { streets: await drawStreets(svg), buildings: readBuildings(svg) };
  })().catch((error: unknown) => {
    offlineGround = undefined;
    throw error;
  });
  return offlineGround;
}
