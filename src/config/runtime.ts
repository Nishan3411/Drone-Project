export type DataMode = "demo" | "simulator" | "live";

function readPublicEnv(name: string): string | undefined {
  const value = import.meta.env[name];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

const browserOrigin = typeof window === "undefined" ? "" : window.location.origin;

export const runtimeConfig = {
  apiBaseUrl: readPublicEnv("VITE_API_BASE_URL") ?? `${browserOrigin}/api`,
  socketUrl: readPublicEnv("VITE_SOCKET_URL") ?? browserOrigin,
  defaultDataMode: (["live", "simulator"].includes(readPublicEnv("VITE_DATA_MODE") ?? "")
    ? readPublicEnv("VITE_DATA_MODE")
    : "demo") as DataMode,
  /** Satellite ground for the map; without one the bundled street map is used. */
  maptilerKey: readPublicEnv("VITE_MAPTILER_KEY"),
  satelliteTileUrl: readPublicEnv("VITE_SATELLITE_TILE_URL"),
  satelliteAttribution: readPublicEnv("VITE_SATELLITE_ATTRIBUTION"),
  telemetryIntervalMs: 1_000,
  simulatedAlertIntervalMs: 22_000,
} as const;
