import { z } from "zod";
import { FLIGHT_STATES, type DroneTelemetry } from "./drone-provider";

const telemetrySchema = z.object({
  timestamp: z.string().datetime(),
  sequence: z.number().int().positive(),
  deviceId: z.string().min(3),
  missionId: z.string().min(1),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  altitude: z.number().min(-10).max(500),
  heading: z.number().min(-360).max(360),
  speed: z.number().min(0).max(100),
  battery: z.number().min(0).max(100),
  flightState: z.enum(FLIGHT_STATES),
  gpsAccuracy: z.number().positive().max(1000),
});
export function validateTelemetry(
  input: unknown,
  previous?: DroneTelemetry | null,
): DroneTelemetry {
  const value = telemetrySchema.parse(input);
  if (Math.abs(Date.now() - new Date(value.timestamp).getTime()) > 30_000)
    throw Object.assign(new Error("Telemetry timestamp outside allowed window"), {
      status: 422,
      code: "TELEMETRY_TIMESTAMP_INVALID",
    });
  if (previous) {
    if (value.sequence <= previous.sequence)
      throw Object.assign(new Error("Duplicate or replayed telemetry"), {
        status: 409,
        code: "TELEMETRY_REPLAY",
      });
    const seconds = Math.max(
      0.001,
      (new Date(value.timestamp).getTime() - new Date(previous.timestamp).getTime()) / 1000,
    );
    const metres = Math.hypot(
      (value.latitude - previous.latitude) * 111_320,
      (value.longitude - previous.longitude) * 111_320 * Math.cos((value.latitude * Math.PI) / 180),
    );
    if (metres / seconds > 120)
      throw Object.assign(new Error("Impossible position jump"), {
        status: 422,
        code: "TELEMETRY_IMPOSSIBLE_JUMP",
      });
  }
  return value;
}
