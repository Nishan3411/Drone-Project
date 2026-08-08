import type { TelemetryProvider } from "@/providers/contracts/telemetry-provider";
import { nextDemoRandom } from "./demo-random";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const mockTelemetryProvider: TelemetryProvider = {
  mode: "demo",
  next(current, missionState) {
    if (missionState !== "ACTIVE" && missionState !== "MANUAL") return current;
    const heading = (current.heading + (nextDemoRandom() - 0.5) * 2 + 360) % 360;
    const rad = (heading * Math.PI) / 180;
    return {
      ...current,
      battery: clamp(current.battery - 0.035, 6, 100),
      altitude: clamp(current.altitude + (nextDemoRandom() - 0.5) * 1.1, 60, 110),
      speed: clamp(current.speed + (nextDemoRandom() - 0.5) * 0.6, 6, 18),
      verticalSpeed: Number(((nextDemoRandom() - 0.5) * 1.6).toFixed(1)),
      signal: clamp(current.signal + (nextDemoRandom() - 0.5) * 2.4, 62, 99),
      satellites: clamp(Math.round(current.satellites + (nextDemoRandom() - 0.5)), 9, 18),
      distanceHome: clamp(current.distanceHome + 0.004, 0.1, 9),
      flightTimeSec: current.flightTimeSec + 1,
      cpuTemp: clamp(current.cpuTemp + (nextDemoRandom() - 0.5) * 0.4, 42, 74),
      windSpeed: clamp(current.windSpeed + (nextDemoRandom() - 0.5) * 0.3, 0.4, 13),
      heading,
      lat: clamp(current.lat + Math.cos(rad) * 0.00006, 23.011, 23.028),
      lng: clamp(current.lng + Math.sin(rad) * 0.00006, 72.557, 72.578),
    };
  },
};
