export type ConnectionState = "CONNECTED" | "DEGRADED" | "DISCONNECTED" | "UNAVAILABLE";
export type Subsystem =
  "backend" | "socket" | "drone" | "camera" | "gps" | "ai" | "database" | "payload" | "cloud";

export type ConnectionStatus = Record<Subsystem, ConnectionState>;

export const DEMO_CONNECTION_STATUS: ConnectionStatus = {
  backend: "UNAVAILABLE",
  socket: "DISCONNECTED",
  drone: "CONNECTED",
  camera: "CONNECTED",
  gps: "CONNECTED",
  ai: "CONNECTED",
  database: "UNAVAILABLE",
  payload: "CONNECTED",
  cloud: "CONNECTED",
};
