import type { Telemetry } from "@/lib/mission-types";
import { openAuthenticatedSocket } from "./authenticated-socket";

interface TelemetryEvent extends Partial<Telemetry> {
  sequence: number;
  missionId: string;
  recordedAt: string;
}

export function connectMissionSocket(
  missionId: string,
  handlers: {
    onTelemetry: (event: TelemetryEvent) => void;
    onConnection: (connected: boolean) => void;
    onSupplyMission?: (event: { type: string; data: unknown }) => void;
    onAlert?: () => void;
  },
) {
  const { socket, close } = openAuthenticatedSocket();
  socket.on("connect", () => {
    handlers.onConnection(true);
    socket.emit("mission:join", missionId);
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
  return close;
}
