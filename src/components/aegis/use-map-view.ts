import { useEffect, useState } from "react";
import { useMission } from "@/lib/mission-store";
import type { Telemetry } from "@/lib/mission-types";

/** True when there is room for panels to float over the map. */
export function useWideScreen() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const apply = () => setWide(query.matches);
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);
  return wide;
}

/** The scout's telemetry, or null until a drone has reported a position. */
export function useScoutPosition(): Telemetry | null {
  const { telemetry } = useMission();
  return telemetry.lat || telemetry.lng ? telemetry : null;
}
