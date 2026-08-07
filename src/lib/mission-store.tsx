import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { AlertItem, Detection, MissionState, Payload, Telemetry } from "./mission-types";
import {
  HOME,
  INITIAL_ALERTS,
  INITIAL_DETECTIONS,
  MISSION_ID,
  PAYLOADS,
  WAYPOINTS,
} from "./mock-data";

export type AuthStage =
  | "AI_VERIFICATION"
  | "LOCATION_VERIFICATION"
  | "SAFETY_VALIDATION"
  | "OPERATOR_AUTHORIZATION"
  | "PAYLOAD_RELEASE"
  | "DROP_CONFIRMED";

export const AUTH_STAGES: { key: AuthStage; label: string; detail: string }[] = [
  { key: "AI_VERIFICATION", label: "AI Verification", detail: "Classification confidence ≥ 90%" },
  {
    key: "LOCATION_VERIFICATION",
    label: "Location Verification",
    detail: "GPS fix cross-checked with mission plan",
  },
  {
    key: "SAFETY_VALIDATION",
    label: "Safety Validation",
    detail: "Geofence, altitude and clearance checks",
  },
  {
    key: "OPERATOR_AUTHORIZATION",
    label: "Operator Authorization",
    detail: "Human-in-the-loop confirmation required",
  },
  { key: "PAYLOAD_RELEASE", label: "Payload Release", detail: "Servo unlock and controlled drop" },
  { key: "DROP_CONFIRMED", label: "Drop Confirmation", detail: "Impact telemetry acknowledged" },
];

const INITIAL_TELEMETRY: Telemetry = {
  battery: 78,
  altitude: 84.2,
  speed: 12.4,
  verticalSpeed: 0.4,
  signal: 92,
  satellites: 14,
  distanceHome: 1.42,
  flightTimeSec: 9 * 60 + 38,
  cpuTemp: 54.6,
  windSpeed: 4.8,
  heading: 47,
  lat: 23.0194,
  lng: 72.5668,
};

interface MissionContextValue {
  telemetry: Telemetry;
  missionState: MissionState;
  setMissionState: (s: MissionState) => void;
  detections: Detection[];
  selectedTargetId: string;
  selectTarget: (id: string) => void;
  selectedTarget: Detection | undefined;
  alerts: AlertItem[];
  pushAlert: (a: Omit<AlertItem, "id" | "time" | "mission">) => void;
  acknowledgeAlert: (id: string) => void;
  payloads: Payload[];
  authStageIndex: number;
  advanceAuth: () => void;
  authorizePayload: () => void;
  resetAuth: () => void;
  demoMode: boolean;
  setDemoMode: (v: boolean) => void;
  cloudConnected: boolean;
  setCloudConnected: (v: boolean) => void;
  utcTime: string;
  progress: number;
}

const MissionContext = createContext<MissionContextValue | null>(null);

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

function fmtClock(d: Date) {
  return d.toISOString().slice(11, 19);
}

export function MissionProvider({ children }: { children: ReactNode }) {
  const [telemetry, setTelemetry] = useState<Telemetry>(INITIAL_TELEMETRY);
  const [missionState, setMissionState] = useState<MissionState>("ACTIVE");
  const [detections, setDetections] = useState<Detection[]>(INITIAL_DETECTIONS);
  const [selectedTargetId, setSelectedTargetId] = useState("TGT-0842");
  const [alerts, setAlerts] = useState<AlertItem[]>(INITIAL_ALERTS);
  const [payloads, setPayloads] = useState<Payload[]>(PAYLOADS);
  const [authStageIndex, setAuthStageIndex] = useState(3);
  const [demoMode, setDemoMode] = useState(true);
  const [cloudConnected, setCloudConnected] = useState(true);
  const [utcTime, setUtcTime] = useState("--:--:--");
  const [progress, setProgress] = useState(0.42);
  const alertSeq = useRef(2042);

  const pushAlert = useCallback((a: Omit<AlertItem, "id" | "time" | "mission">) => {
    alertSeq.current += 1;
    const item: AlertItem = {
      ...a,
      id: `ALR-${alertSeq.current}`,
      time: fmtClock(new Date()),
      mission: MISSION_ID,
    };
    setAlerts((prev) => [item, ...prev].slice(0, 60));
  }, []);

  // Clock
  useEffect(() => {
    const t = setInterval(() => setUtcTime(fmtClock(new Date())), 1000);
    setUtcTime(fmtClock(new Date()));
    return () => clearInterval(t);
  }, []);

  // Demo simulation loop
  useEffect(() => {
    if (!demoMode) return;
    const running = missionState === "ACTIVE" || missionState === "MANUAL";
    const t = setInterval(() => {
      setTelemetry((prev) => {
        if (!running) return prev;
        const heading = (prev.heading + (Math.random() - 0.5) * 2 + 360) % 360;
        const rad = (heading * Math.PI) / 180;
        const step = 0.00006;
        return {
          ...prev,
          battery: clamp(prev.battery - 0.035, 6, 100),
          altitude: clamp(prev.altitude + (Math.random() - 0.5) * 1.1, 60, 110),
          speed: clamp(prev.speed + (Math.random() - 0.5) * 0.6, 6, 18),
          verticalSpeed: Number(((Math.random() - 0.5) * 1.6).toFixed(1)),
          signal: clamp(prev.signal + (Math.random() - 0.5) * 2.4, 62, 99),
          satellites: clamp(Math.round(prev.satellites + (Math.random() - 0.5)), 9, 18),
          distanceHome: clamp(prev.distanceHome + 0.004, 0.1, 9),
          flightTimeSec: prev.flightTimeSec + 1,
          cpuTemp: clamp(prev.cpuTemp + (Math.random() - 0.5) * 0.4, 42, 74),
          windSpeed: clamp(prev.windSpeed + (Math.random() - 0.5) * 0.3, 0.4, 13),
          heading,
          lat: clamp(prev.lat + Math.cos(rad) * step, 23.011, 23.028),
          lng: clamp(prev.lng + Math.sin(rad) * step, 72.557, 72.578),
        };
      });

      setDetections((prev) =>
        prev.map((d) =>
          d.status === "LOST"
            ? d
            : {
                ...d,
                confidence: Number(
                  clamp(d.confidence + (Math.random() - 0.48) * 0.8, 62, 99.2).toFixed(1),
                ),
                trackedSec: d.trackedSec + 1,
                box: {
                  ...d.box,
                  x: clamp(d.box.x + (Math.random() - 0.5) * 0.006, 0.04, 0.78),
                  y: clamp(d.box.y + (Math.random() - 0.5) * 0.004, 0.08, 0.66),
                },
              },
        ),
      );

      if (running) setProgress((p) => clamp(p + 0.0012, 0, 1));
    }, 1000);
    return () => clearInterval(t);
  }, [demoMode, missionState]);

  // Occasional simulated alerts
  useEffect(() => {
    if (!demoMode) return;
    const t = setInterval(() => {
      const pool: Omit<AlertItem, "id" | "time" | "mission">[] = [
        {
          severity: "INFO",
          title: "TRACK REACQUIRED",
          message: "TGT-0842 re-locked by edge tracker",
          category: "Detection",
          coords: "23.0225° N, 72.5714° E",
          status: "ACTIVE",
        },
        {
          severity: "WARNING",
          title: "WIND SHEAR",
          message: "Gust exceeded 9.5 m/s at 84 m AGL",
          category: "System",
          coords: "23.0201° N, 72.5683° E",
          status: "ACTIVE",
        },
        {
          severity: "INFO",
          title: "WAYPOINT REACHED",
          message: "WP-02 Corridor North confirmed",
          category: "Navigation",
          coords: "23.0194° N, 72.5668° E",
          status: "RESOLVED",
        },
      ];
      pushAlert(pool[Math.floor(Math.random() * pool.length)]!);
    }, 22000);
    return () => clearInterval(t);
  }, [demoMode, pushAlert]);

  const acknowledgeAlert = useCallback((id: string) => {
    setAlerts((prev) =>
      prev.map((a) => (a.id === id ? { ...a, status: "ACKNOWLEDGED" as const } : a)),
    );
  }, []);

  const advanceAuth = useCallback(() => setAuthStageIndex((i) => Math.min(i + 1, 5)), []);
  const resetAuth = useCallback(() => {
    setAuthStageIndex(3);
    setPayloads((prev) =>
      prev.map((p) => (p.id === "PL-01" ? { ...p, status: "READY", mechanism: "LOCKED" } : p)),
    );
  }, []);

  const authorizePayload = useCallback(() => {
    setAuthStageIndex(5);
    setPayloads((prev) =>
      prev.map((p) => (p.id === "PL-01" ? { ...p, status: "RELEASED", mechanism: "UNLOCKED" } : p)),
    );
    pushAlert({
      severity: "HIGH",
      title: "PAYLOAD RELEASED",
      message: "Medical Kit #01 released over TGT-0842 — drop confirmed",
      category: "Payload",
      coords: "23.0225° N, 72.5714° E",
      status: "RESOLVED",
    });
  }, [pushAlert]);

  const selectedTarget = useMemo(
    () => detections.find((d) => d.id === selectedTargetId),
    [detections, selectedTargetId],
  );

  const value: MissionContextValue = {
    telemetry,
    missionState,
    setMissionState,
    detections,
    selectedTargetId,
    selectTarget: setSelectedTargetId,
    selectedTarget,
    alerts,
    pushAlert,
    acknowledgeAlert,
    payloads,
    authStageIndex,
    advanceAuth,
    authorizePayload,
    resetAuth,
    demoMode,
    setDemoMode,
    cloudConnected,
    setCloudConnected,
    utcTime,
    progress,
  };

  return <MissionContext.Provider value={value}>{children}</MissionContext.Provider>;
}

export function useMission() {
  const ctx = useContext(MissionContext);
  if (!ctx) throw new Error("useMission must be used within MissionProvider");
  return ctx;
}

export const MISSION_HOME = HOME;
export const MISSION_WAYPOINTS = WAYPOINTS;

export function formatDuration(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function batteryIntelligence(battery: number, distanceHomeKm: number) {
  const totalMin = battery * 0.31;
  const rthMin = 2.4 + distanceHomeKm * 3.4;
  const reserve = Math.max(totalMin - rthMin, 0);
  const safe = reserve > 4;
  return {
    totalMin,
    rthMin,
    reserve,
    status: safe ? ("SAFE TO CONTINUE" as const) : ("RETURN TO HOME" as const),
    safe,
  };
}

export function minSec(mins: number) {
  const m = Math.floor(mins);
  const s = Math.round((mins - m) * 60);
  return `${m} min ${String(s).padStart(2, "0")} sec`;
}
