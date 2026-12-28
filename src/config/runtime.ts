export type DataMode = "demo" | "simulator" | "live";

function readPublicEnv(name: string): string | undefined {
  const value = import.meta.env[name];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

const browserOrigin = typeof window === "undefined" ? "" : window.location.origin;

const isLoopback = (url: string) =>
  /^(https?|wss?):\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(url);

/**
 * A server address for this page. "localhost" means the visitor's own device, so a built site
 * (which serves its own API) ignores such an address, as does a page opened from another device.
 */
function serverUrl(name: string): string | undefined {
  const url = readPublicEnv(name);
  if (!url || !isLoopback(url)) return url;
  return import.meta.env.PROD || (browserOrigin && !isLoopback(browserOrigin)) ? undefined : url;
}

export const runtimeConfig = {
  apiBaseUrl: serverUrl("VITE_API_BASE_URL") ?? `${browserOrigin}/api`,
  socketUrl: serverUrl("VITE_SOCKET_URL") ?? browserOrigin,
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
