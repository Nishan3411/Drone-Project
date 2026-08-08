export type DataMode = "demo" | "live";

function readPublicEnv(name: string): string | undefined {
  const value = import.meta.env[name];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export const runtimeConfig = {
  apiBaseUrl: readPublicEnv("VITE_API_BASE_URL") ?? "http://127.0.0.1:4000/api",
  socketUrl: readPublicEnv("VITE_SOCKET_URL") ?? "http://127.0.0.1:4000",
  defaultDataMode: (readPublicEnv("VITE_DATA_MODE") === "live" ? "live" : "demo") as DataMode,
  telemetryIntervalMs: 1_000,
  simulatedAlertIntervalMs: 22_000,
} as const;
