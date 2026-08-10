import { io, type Socket } from "socket.io-client";
import { runtimeConfig } from "@/config/runtime";
import type { Telemetry } from "@/lib/mission-types";
import { authToken } from "@/services/api/api-client";

interface TelemetryEvent extends Partial<Telemetry> {
  sequence: number;
  missionId: string;
  recordedAt: string;
}
let socket: Socket | undefined;

export function connectMissionSocket(
  missionId: string,
  handlers: {
    onTelemetry: (event: TelemetryEvent) => void;
    onConnection: (connected: boolean) => void;
    onSupplyMission?: (event: { type: string; data: unknown }) => void;
    onAlert?: () => void;
  },
) {
  socket = io(runtimeConfig.socketUrl || "http://localhost:4000", {
    transports: ["websocket"],
    reconnection: true,
    auth: { token: authToken.get() },
  });
  socket.on("connect", () => {
    handlers.onConnection(true);
    socket?.emit("mission:join", missionId);
  });
  socket.on("disconnect", () => handlers.onConnection(false));
  socket.on("drone:telemetry", handlers.onTelemetry);
  socket.on("DRONE_TELEMETRY", handlers.onTelemetry);
  socket.on("supply:mission", (event) => handlers.onSupplyMission?.(event));
  for (const event of [
    "ALERT_CREATED",
    "ALERT_ACKNOWLEDGED",
    "ALERT_ASSIGNED",
    "ALERT_IN_PROGRESS",
    "ALERT_ESCALATED",
    "ALERT_RESOLVED",
    "ALERT_CANCELLED",
  ]) {
    socket.on(event, () => handlers.onAlert?.());
  }
  return () => {
    socket?.disconnect();
    socket = undefined;
  };
}
