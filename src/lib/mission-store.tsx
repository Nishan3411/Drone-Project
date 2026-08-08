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
import { runtimeConfig } from "@/config/runtime";
import { calculateBatteryEstimate } from "@/domain/telemetry/battery-model";
import { selectSelectedTarget } from "@/domain/mission/selectors";
import { getMissionDataProvider } from "@/providers/mission-data-source";
import { mockMissionResources } from "@/providers/mock/mock-mission-resources";
import { DEMO_CONNECTION_STATUS, type ConnectionStatus } from "@/types/connection";
import { connectMissionSocket } from "@/services/socket/mission-socket";
import { resetDemoRandom } from "@/providers/mock/demo-random";
import { payloadService } from "@/services/api/payload-service";
import { commandService } from "@/services/api/command-service";

const resources = mockMissionResources;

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
  sourceMode: "demo" | "live";
  mission: { id: string; type: string; operationArea: string };
  drone: { id: string };
  operator: typeof resources.operator;
  home: typeof resources.home;
  waypoints: typeof resources.waypoints;
  geofence: typeof resources.geofence;
  noFlyZone: typeof resources.noFlyZone;
  missionHistory: typeof resources.missionHistory;
  analytics: typeof resources.analytics;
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
  authorizePayload: () => Promise<void>;
  resetAuth: () => void;
  demoMode: boolean;
  setDemoMode: (v: boolean) => void;
  resetDemo: () => void;
  cloudConnected: boolean;
  setCloudConnected: (v: boolean) => void;
  utcTime: string;
  progress: number;
  connections: ConnectionStatus;
}

const MissionContext = createContext<MissionContextValue | null>(null);

function fmtClock(d: Date) {
  return d.toISOString().slice(11, 19);
}

export function MissionProvider({ children }: { children: ReactNode }) {
  const [telemetry, setTelemetry] = useState<Telemetry>(INITIAL_TELEMETRY);
  const [missionState, setMissionState] = useState<MissionState>("ACTIVE");
  const [detections, setDetections] = useState<Detection[]>([...resources.initialDetections]);
  const [selectedTargetId, setSelectedTargetId] = useState("TGT-0842");
  const [alerts, setAlerts] = useState<AlertItem[]>([...resources.initialAlerts]);
  const [payloads, setPayloads] = useState<Payload[]>([...resources.payloads]);
  const [authStageIndex, setAuthStageIndex] = useState(3);
  const [demoMode, setDemoMode] = useState(runtimeConfig.defaultDataMode === "demo");
  const [cloudConnected, setCloudConnected] = useState(true);
  const [socketConnected, setSocketConnected] = useState(false);
  const [utcTime, setUtcTime] = useState("--:--:--");
  const [progress, setProgress] = useState(0.42);
  const alertSeq = useRef(2042);
  const demoSnapshot = useRef({
    telemetry: INITIAL_TELEMETRY,
    detections: [...resources.initialDetections],
    progress: 0.42,
  });

  const pushAlert = useCallback((a: Omit<AlertItem, "id" | "time" | "mission">) => {
    alertSeq.current += 1;
    const item: AlertItem = {
      ...a,
      id: `ALR-${alertSeq.current}`,
      time: fmtClock(new Date()),
      mission: resources.mission.id,
    };
    setAlerts((prev) => [item, ...prev].slice(0, 60));
  }, []);

  // Clock
  useEffect(() => {
    const t = setInterval(() => setUtcTime(fmtClock(new Date())), 1000);
    setUtcTime(fmtClock(new Date()));
    return () => clearInterval(t);
  }, []);

  // Demo data is generated by a provider so live sources can replace it later.
  useEffect(() => {
    if (!demoMode) return;
    const t = setInterval(() => {
      const next = getMissionDataProvider("demo").nextTick(demoSnapshot.current, missionState);
      demoSnapshot.current = next;
      setTelemetry(next.telemetry);
      setDetections(next.detections);
      setProgress(next.progress);
    }, runtimeConfig.telemetryIntervalMs);
    return () => clearInterval(t);
  }, [demoMode, missionState]);

  // Occasional simulated alerts
  useEffect(() => {
    if (!demoMode) return;
    const t = setInterval(() => {
      pushAlert(getMissionDataProvider("demo").createAlert());
    }, runtimeConfig.simulatedAlertIntervalMs);
    return () => clearInterval(t);
  }, [demoMode, pushAlert]);

  useEffect(() => {
    if (demoMode) {
      setSocketConnected(false);
      return;
    }
    return connectMissionSocket(resources.mission.id, {
      onConnection: setSocketConnected,
      onTelemetry: (event) =>
        setTelemetry((current) => ({
          ...current,
          ...Object.fromEntries(Object.entries(event).filter(([key]) => key in current)),
        })),
    });
  }, [demoMode]);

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

  const resetDemo = useCallback(() => {
    resetDemoRandom();
    const snapshot = {
      telemetry: INITIAL_TELEMETRY,
      detections: [...resources.initialDetections],
      progress: 0.42,
    };
    demoSnapshot.current = snapshot;
    alertSeq.current = 2042;
    setTelemetry(snapshot.telemetry);
    setDetections(snapshot.detections);
    setProgress(snapshot.progress);
    setAlerts([...resources.initialAlerts]);
    setPayloads([...resources.payloads]);
    setMissionState("ACTIVE");
    setSelectedTargetId("TGT-0842");
    setAuthStageIndex(3);
    setCloudConnected(true);
  }, []);

  const authorizePayload = useCallback(async () => {
    const target = detections.find((detection) => detection.id === selectedTargetId);
    const payload = payloads[0];
    if (!target || !payload) throw new Error("Target and payload are required");
    if (!demoMode) {
      try {
        const request = await payloadService.requestAuthorization({
          missionId: resources.mission.id,
          payloadId: payload.id,
          targetId: target.id,
          confidence: target.confidence,
          tracking: true,
          locationVerified: true,
          geofenceClear: true,
          groundClear: true,
          weatherSafe: true,
        });
        await payloadService.approve(request.id);
        await commandService.submit(resources.mission.id, "PAYLOAD_RELEASE", request.id);
      } catch (error) {
        pushAlert({
          severity: "CRITICAL",
          title: "PAYLOAD RELEASE REJECTED",
          message: error instanceof Error ? error.message : "Server authorization failed",
          category: "Payload",
          coords: `${target.lat.toFixed(4)}° N, ${target.lng.toFixed(4)}° E`,
          status: "ACTIVE",
        });
        return;
      }
    }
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
  }, [demoMode, detections, payloads, pushAlert, selectedTargetId]);

  const selectedTarget = useMemo(
    () => selectSelectedTarget(detections, selectedTargetId),
    [detections, selectedTargetId],
  );

  const value: MissionContextValue = {
    sourceMode: demoMode ? "demo" : "live",
    mission: resources.mission,
    drone: resources.drone,
    operator: resources.operator,
    home: resources.home,
    waypoints: resources.waypoints,
    geofence: resources.geofence,
    noFlyZone: resources.noFlyZone,
    missionHistory: resources.missionHistory,
    analytics: resources.analytics,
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
    resetDemo,
    cloudConnected,
    setCloudConnected,
    utcTime,
    progress,
    connections: demoMode
      ? {
          ...DEMO_CONNECTION_STATUS,
          cloud: cloudConnected ? "CONNECTED" : "DISCONNECTED",
        }
      : {
          backend: "UNAVAILABLE",
          socket: socketConnected ? "CONNECTED" : "DISCONNECTED",
          drone: socketConnected ? "CONNECTED" : "DISCONNECTED",
          camera: "UNAVAILABLE",
          gps: socketConnected ? "CONNECTED" : "UNAVAILABLE",
          ai: socketConnected ? "CONNECTED" : "UNAVAILABLE",
          database: "UNAVAILABLE",
          payload: "UNAVAILABLE",
          cloud: cloudConnected ? "CONNECTED" : "DISCONNECTED",
        },
  };

  return <MissionContext.Provider value={value}>{children}</MissionContext.Provider>;
}

export function useMission() {
  const ctx = useContext(MissionContext);
  if (!ctx) throw new Error("useMission must be used within MissionProvider");
  return ctx;
}

export const MISSION_HOME = resources.home;
export const MISSION_WAYPOINTS = resources.waypoints;

export function formatDuration(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function batteryIntelligence(battery: number, distanceHomeKm: number) {
  return calculateBatteryEstimate(battery, distanceHomeKm);
}

export function minSec(mins: number) {
  const m = Math.floor(mins);
  const s = Math.round((mins - m) * 60);
  return `${m} min ${String(s).padStart(2, "0")} sec`;
}
