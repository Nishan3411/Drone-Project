import type { AlertProvider } from "@/providers/contracts/alert-provider";
import { nextDemoRandom } from "./demo-random";

const ALERT_POOL = [
  {
    severity: "INFO",
    title: "TRACK REACQUIRED",
    message: "TGT-0842 re-locked by edge tracker",
    category: "Detection",
    coords: "23.0225° N, 72.5714° E",
    status: "CREATED",
  },
  {
    severity: "WARNING",
    title: "WIND SHEAR",
    message: "Gust exceeded 9.5 m/s at 84 m AGL",
    category: "System",
    coords: "23.0201° N, 72.5683° E",
    status: "CREATED",
  },
  {
    severity: "INFO",
    title: "WAYPOINT REACHED",
    message: "WP-02 Corridor North confirmed",
    category: "Navigation",
    coords: "23.0194° N, 72.5668° E",
    status: "RESOLVED",
  },
] as const;

export const mockAlertProvider: AlertProvider = {
  mode: "demo",
  create() {
    return ALERT_POOL[Math.floor(nextDemoRandom() * ALERT_POOL.length)]!;
  },
};
