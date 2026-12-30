import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type * as MapLibre from "maplibre-gl";
import { useViewSettings } from "@/lib/view-settings";
import { STREET_CORNERS, loadOfflineGround, satelliteIsMapTiler, satelliteSource } from "./ground";

export type LatLng = { lat: number; lng: number };
export type Ground = "satellite" | "street";
/** "off": no satellite key is set. "failed": tiles are not arriving, so streets are shown. */
export type SatelliteStatus = "off" | "loading" | "ok" | "failed";

/** WebGL cannot read CSS variables; these mirror the tokens in styles.css. */
const PALETTE = {
  dark: {
    primary: "#60a5fa",
    courier: "#fbbf24",
    muted: "#9ba5b4",
    casing: "#0b0f15",
    ground: "#0f141c",
    building: "#26344a",
    horizon: "#1b2738",
  },
  light: {
    primary: "#1d4ed8",
    courier: "#b45309",
    muted: "#4a5568",
    casing: "#ffffff",
    ground: "#ffffff",
    building: "#cbd5e1",
    horizon: "#dbe4ef",
  },
} as const;
export type MapPalette = { [K in keyof (typeof PALETTE)["dark"]]: string };

interface MapApi {
  map: MapLibre.Map;
  lib: typeof MapLibre;
  palette: MapPalette;
}

const MapContext = createContext<MapApi | null>(null);

export function useMap() {
  const value = useContext(MapContext);
  if (!value) throw new Error("useMap must be used inside MapCanvas");
  return value;
}

/** Children may clean up after the map itself is gone; there is nothing left to undo then. */
const removedMaps = new WeakSet<MapLibre.Map>();

const plainText = (html: string) =>
  new DOMParser().parseFromString(html, "text/html").body.textContent?.trim() ?? "";

/**
 * The ground everything is drawn on. Satellite photos when a key is set and the internet is up;
 * underneath them always the bundled street map, so losing the connection never blanks the map.
 */
export function MapCanvas({
  ground,
  center,
  onMap,
  onSatelliteStatus,
  creditAt,
  children,
}: {
  ground: Ground;
  center: LatLng;
  onMap: (map: MapLibre.Map | null) => void;
  onSatelliteStatus: (status: SatelliteStatus) => void;
  /** Where the map credit goes, when panels cover the bottom left corner. */
  creditAt?: CSSProperties | undefined;
  children: ReactNode;
}) {
  const { theme } = useViewSettings();
  const containerRef = useRef<HTMLDivElement>(null);
  const [engine, setEngine] = useState<{ map: MapLibre.Map; lib: typeof MapLibre }>();
  const [failure, setFailure] = useState<string>();
  const [satellite, setSatellite] = useState<SatelliteStatus>(satelliteSource ? "loading" : "off");
  const [credit, setCredit] = useState("");
  const initialCenter = useRef(center);
  /** Without internet the photos can fail before anything below is listening. */
  const failedEarly = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let map: MapLibre.Map | undefined;
    void (async () => {
      const [loaded, offline] = await Promise.all([
        import("maplibre-gl"),
        loadOfflineGround().catch((error: unknown) => {
          console.warn(error);
          return undefined;
        }),
      ]);
      if (cancelled || !containerRef.current) return;
      const lib = loaded.default as unknown as typeof MapLibre;
      failedEarly.current = false;
      map = new lib.Map({
        container: containerRef.current,
        style: {
          version: 8,
          sources: {},
          layers: [{ id: "ground", type: "background" }],
        },
        center: [initialCenter.current.lng, initialCenter.current.lat],
        zoom: 14.5,
        minZoom: 11,
        maxZoom: 19,
        maxPitch: 72,
        attributionControl: false,
        fadeDuration: 150,
        // On a phone one finger must still scroll the page.
        cooperativeGestures: window.matchMedia("(max-width: 1023px)").matches,
      });
      const instance = map;
      instance.on("error", (event) => {
        if (removedMaps.has(instance)) return;
        if ((event as { sourceId?: string }).sourceId === "satellite") failedEarly.current = true;
        else console.warn("Map:", event.error?.message);
      });
      await instance.once("load");
      if (cancelled) return;
      if (offline) {
        instance.addSource("streets", {
          type: "canvas",
          canvas: offline.streets,
          coordinates: STREET_CORNERS,
          animate: false,
        });
        instance.addLayer({ id: "streets", type: "raster", source: "streets" });
      }
      if (satelliteSource) {
        instance.addSource("satellite", satelliteSource);
        instance.addLayer({ id: "satellite", type: "raster", source: "satellite" });
      }
      if (offline) {
        instance.addSource("buildings", { type: "geojson", data: offline.buildings });
        instance.addLayer({
          id: "buildings",
          type: "fill-extrusion",
          source: "buildings",
          paint: {
            "fill-extrusion-height": ["get", "height"],
            "fill-extrusion-opacity": 0.9,
          },
        });
      }
      setEngine({ map: instance, lib });
    })().catch((error: unknown) => {
      console.error(error);
      if (!cancelled) setFailure("The map needs WebGL, which this browser has turned off.");
    });
    return () => {
      cancelled = true;
      if (map) {
        removedMaps.add(map);
        map.remove();
      }
    };
  }, []);

  const map = engine?.map;
  useEffect(() => {
    if (!map) return;
    onMap(map);
    return () => onMap(null);
  }, [map, onMap]);

  useEffect(() => onSatelliteStatus(satellite), [onSatelliteStatus, satellite]);

  // Are photos arriving? One good tile is enough; a few failures and none good means they are not.
  useEffect(() => {
    if (!map || !satelliteSource) return;
    let failures = 0;
    const onData = (event: MapLibre.MapSourceDataEvent) => {
      if (event.sourceId !== "satellite" || event.tile?.state !== "loaded") return;
      failures = 0;
      setSatellite("ok");
      setCredit(plainText(map.getSource("satellite")?.attribution ?? ""));
    };
    const onError = (event: { sourceId?: string }) => {
      if (event.sourceId !== "satellite") return;
      failures += 1;
      // The tile list itself failing (bad key, no internet) means no tiles at all.
      if (failures >= 4 || !map.getSource<MapLibre.RasterTileSource>("satellite")?.tiles)
        setSatellite("failed");
    };
    if (failedEarly.current) onError({ sourceId: "satellite" });
    const retry = () => {
      failures = 0;
      setSatellite("loading");
      const layerAbove = map.getLayer("buildings") ? "buildings" : undefined;
      map.removeLayer("satellite");
      map.removeSource("satellite");
      map.addSource("satellite", satelliteSource!);
      map.addLayer({ id: "satellite", type: "raster", source: "satellite" }, layerAbove);
    };
    map.on("sourcedata", onData);
    map.on("error", onError);
    window.addEventListener("online", retry);
    return () => {
      map.off("sourcedata", onData);
      map.off("error", onError);
      window.removeEventListener("online", retry);
    };
  }, [map]);

  const photos = ground === "satellite" && satellite === "ok";
  // Photos are dark in either theme, so lines over them always use the bright colours.
  const palette: MapPalette = photos ? PALETTE.dark : PALETTE[theme];

  useEffect(() => {
    if (!map) return;
    const colors = PALETTE[theme];
    map.setPaintProperty("ground", "background-color", colors.ground);
    if (map.getLayer("streets")) {
      // The street map is drawn dark; the light theme inverts it and turns the hues back.
      const light = theme === "light";
      map.setPaintProperty("streets", "raster-brightness-min", light ? 1 : 0);
      map.setPaintProperty("streets", "raster-brightness-max", light ? 0.06 : 1);
      map.setPaintProperty("streets", "raster-hue-rotate", light ? 180 : 0);
      map.setPaintProperty("streets", "raster-saturation", light ? -0.2 : 0);
    }
    if (map.getLayer("buildings")) {
      map.setPaintProperty("buildings", "fill-extrusion-color", colors.building);
      // Plain blocks would hide the real roofs in the photos.
      map.setLayoutProperty("buildings", "visibility", photos ? "none" : "visible");
    }
    if (map.getLayer("satellite"))
      map.setLayoutProperty(
        "satellite",
        "visibility",
        ground === "satellite" && satellite !== "failed" ? "visible" : "none",
      );
    map.setSky({
      "sky-color": colors.horizon,
      "horizon-color": colors.horizon,
      "fog-color": colors.ground,
      "fog-ground-blend": 0.75,
      "horizon-fog-blend": 0.6,
      "sky-horizon-blend": 0.8,
    });
  }, [ground, map, photos, satellite, theme]);

  const api = useMemo(() => (engine ? { ...engine, palette } : null), [engine, palette]);

  return (
    <div className="absolute inset-0 bg-surface">
      {/* Sized, not positioned: the engine's stylesheet makes its container position: relative. */}
      <div ref={containerRef} className="size-full" />
      {api && <MapContext.Provider value={api}>{children}</MapContext.Provider>}
      {failure && (
        <p
          role="alert"
          className="absolute inset-0 grid place-items-center p-6 text-center text-sm"
        >
          {failure}
        </p>
      )}
      <span
        style={creditAt}
        // On a phone the map buttons fill the bottom edge.
        className="absolute left-1 top-1 z-[1] flex sm:bottom-1 sm:top-auto items-center gap-1.5 rounded-sm bg-card/80 px-1 text-[0.6875rem] text-muted-foreground"
      >
        {photos && satelliteIsMapTiler && (
          <a href="https://www.maptiler.com" target="_blank" rel="noreferrer">
            <img
              src="https://api.maptiler.com/resources/logo.svg"
              alt="MapTiler"
              className="h-3.5 w-auto"
            />
          </a>
        )}
        {photos && credit ? credit : "© OpenStreetMap contributors"}
      </span>
    </div>
  );
}

/** Pins its children to a place on the ground. The point is the centre of a zero-size box. */
export function MapMarker({
  lat,
  lng,
  zIndex = 1,
  children,
}: LatLng & { zIndex?: number; children: ReactNode }) {
  const { map, lib } = useMap();
  const [element] = useState(() => document.createElement("div"));
  const marker = useRef<MapLibre.Marker | null>(null);

  useLayoutEffect(() => {
    const created = new lib.Marker({ element, subpixelPositioning: true })
      .setLngLat([lng, lat])
      .addTo(map);
    marker.current = created;
    return () => {
      if (!removedMaps.has(map)) created.remove();
    };
    // Position changes are applied below without rebuilding the marker.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [element, lib, map]);

  useLayoutEffect(() => {
    marker.current?.setLngLat([lng, lat]);
  }, [lat, lng]);
  useLayoutEffect(() => {
    element.style.zIndex = String(zIndex);
  }, [element, zIndex]);

  return createPortal(children, element);
}

/** A line on the ground, or a closed area when `fill` is given. */
export function MapLine({
  id,
  points,
  color,
  width = 2,
  opacity = 1,
  dash,
  casing = false,
  fill,
}: {
  id: string;
  points: readonly LatLng[];
  color: string;
  width?: number;
  opacity?: number;
  dash?: [number, number];
  /** A contrasting outline, for lines that must stand out on photos. */
  casing?: boolean;
  fill?: number;
}) {
  const { map, palette } = useMap();
  const dashKey = dash?.join(",");

  useEffect(() => {
    map.addSource(id, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    if (fill !== undefined) map.addLayer({ id: `${id}-fill`, type: "fill", source: id });
    if (casing)
      map.addLayer({
        id: `${id}-casing`,
        type: "line",
        source: id,
        layout: { "line-cap": "round", "line-join": "round" },
      });
    map.addLayer({
      id: `${id}-line`,
      type: "line",
      source: id,
      layout: { "line-cap": dashKey ? "butt" : "round", "line-join": "round" },
    });
    return () => {
      if (removedMaps.has(map)) return;
      for (const part of ["line", "casing", "fill"])
        if (map.getLayer(`${id}-${part}`)) map.removeLayer(`${id}-${part}`);
      map.removeSource(id);
    };
  }, [casing, dashKey, fill, id, map]);

  useEffect(() => {
    const coordinates = points.map((p) => [p.lng, p.lat]);
    if (fill !== undefined && coordinates[0]) coordinates.push(coordinates[0]);
    map.getSource<MapLibre.GeoJSONSource>(id)?.setData({
      type: "Feature",
      properties: {},
      geometry:
        fill !== undefined
          ? { type: "Polygon", coordinates: [coordinates] }
          : { type: "LineString", coordinates },
    });
  }, [casing, dashKey, fill, id, map, points]);

  useEffect(() => {
    map.setPaintProperty(`${id}-line`, "line-color", color);
    map.setPaintProperty(`${id}-line`, "line-width", width);
    map.setPaintProperty(`${id}-line`, "line-opacity", opacity);
    if (dashKey)
      map.setPaintProperty(`${id}-line`, "line-dasharray", dashKey.split(",").map(Number));
    if (casing) {
      map.setPaintProperty(`${id}-casing`, "line-color", palette.casing);
      map.setPaintProperty(`${id}-casing`, "line-width", width + 3);
      map.setPaintProperty(`${id}-casing`, "line-opacity", 0.55);
    }
    if (fill !== undefined) {
      map.setPaintProperty(`${id}-fill`, "fill-color", color);
      map.setPaintProperty(`${id}-fill`, "fill-opacity", fill);
    }
  }, [casing, color, dashKey, fill, id, map, opacity, palette.casing, width]);

  return null;
}

/** Many patches of ground in one colour, given as closed rings of [lng, lat]. */
export function MapPatches({
  id,
  rings,
  color,
  opacity,
}: {
  id: string;
  rings: readonly [number, number][][];
  color: string;
  opacity: number;
}) {
  const { map } = useMap();
  useEffect(() => {
    map.addSource(id, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({
      id: `${id}-fill`,
      type: "fill",
      source: id,
      // Smoothed edges would show as seams between touching patches.
      paint: { "fill-antialias": false },
    });
    return () => {
      if (removedMaps.has(map)) return;
      map.removeLayer(`${id}-fill`);
      map.removeSource(id);
    };
  }, [id, map]);
  useEffect(() => {
    map.getSource<MapLibre.GeoJSONSource>(id)?.setData({
      type: "Feature",
      properties: {},
      geometry: { type: "MultiPolygon", coordinates: rings.map((ring) => [ring]) },
    });
  }, [id, map, rings]);
  useEffect(() => {
    map.setPaintProperty(`${id}-fill`, "fill-color", color);
    map.setPaintProperty(`${id}-fill`, "fill-opacity", opacity);
  }, [color, id, map, opacity]);
  return null;
}
