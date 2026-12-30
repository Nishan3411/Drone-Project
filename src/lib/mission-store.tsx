import type { NeedsAssessment } from "@/features/rescue-detection/needs-assessment";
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
import type {
  AlertItem,
  Detection,
  MissionState,
  Payload,
  RescuePayloadKind,
  RescueLocation,
  Telemetry,
  VerifiedRescueTarget,
  Waypoint,
} from "./mission-types";
import { runtimeConfig } from "@/config/runtime";
import { markWaypoints } from "@/domain/telemetry/flight-route";
import { calculateBatteryEstimate } from "@/domain/telemetry/battery-model";
import { selectSelectedTarget } from "@/domain/mission/selectors";
import type { DemoTick } from "@/providers/contracts/mission-data-provider";
import { getMissionDataProvider } from "@/providers/mission-data-source";
import { mockMissionResources } from "@/providers/mock/mock-mission-resources";
import {
  startAreaSearch as beginAreaSearch,
  type AreaSearch,
} from "@/providers/mock/area-search-flight";
import { rescueIdFor } from "@/shared/rescue-id";
import { readOperatorSettings } from "@/lib/operator-settings";
import { DEMO_CONNECTION_STATUS, type ConnectionStatus } from "@/types/connection";
import { connectMissionSocket } from "@/services/socket/mission-socket";
import { resetDemoRandom } from "@/providers/mock/demo-random";
import { payloadService } from "@/services/api/payload-service";
import { commandService } from "@/services/api/command-service";
import type { RescueDetection } from "@/features/rescue-detection/types";
import { rescueSupplyService } from "@/services/api/rescue-supply-service";
import { alertService } from "@/services/api/alert-service";
import { apiRequest, authToken } from "@/services/api/api-client";
import { fleetService, type FleetState } from "@/services/api/fleet-service";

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
  distanceHome: 0.85,
  flightTimeSec: 9 * 60 + 38,
  cpuTemp: 54.6,
  windSpeed: 4.8,
  heading: 54,
  roll: 0,
  pitch: -6.8,
  lat: 23.0194,
  lng: 72.5668,
};
/** The demo opens mid-flight: just past the second waypoint, heading for the third. */
const INITIAL_LEG = 3;
/** Metres. High enough to see a wide strip, below the 120 m legal limit for drones in India. */
const AREA_SEARCH_ALTITUDE = 100;
const UNAVAILABLE_TELEMETRY: Telemetry = Object.fromEntries(
  Object.keys(INITIAL_TELEMETRY).map((key) => [key, 0]),
) as unknown as Telemetry;

interface MissionContextValue {
  sourceMode: "demo" | "simulator" | "live";
  mission: { id: string; type: string; operationArea: string };
  drone: { id: string };
  operator: typeof resources.operator;
  home: typeof resources.home;
  waypoints: Waypoint[];
  geofence: typeof resources.geofence;
  noFlyZone: typeof resources.noFlyZone;
  missionHistory: typeof resources.missionHistory;
  rescueTimeline: { t: string; label: string; detail: string }[];
  verifiedRescueTargets: VerifiedRescueTarget[];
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
  acknowledgeAlert: (id: string) => Promise<void>;
  upsertRescueDetection: (detection: RescueDetection, location: RescueLocation) => void;
  recordRescueDecision: (detection: RescueDetection, decision: string) => void;
  /** Records an operator-confirmed person and returns the rescue target id (e.g. RESCUE-01). */
  confirmRescueTarget: (
    detection: RescueDetection,
    location: RescueLocation,
    assessment?: NeedsAssessment,
    /** Small JPEG data URL of the person, cropped from the drone frame. */
    photo?: string,
    /** The number the server gave this person. */
    assignedId?: string,
  ) => string;
  createRescueSupplyMission: (
    targetId: string,
    payloadKind: RescuePayloadKind,
    quantity: number,
  ) => Promise<void>;
  authorizeRescueDelivery: (targetId: string, justification?: string) => Promise<void>;
  dispatchRescueDelivery: (targetId: string) => Promise<void>;
  completeRescueDelivery: (targetId: string) => Promise<void>;
  hydrateRescueWorkflow: () => Promise<void>;
  /** Scout + courier fleet (demo mode); null until the first read. */
  fleet: FleetState | null;
  payloads: Payload[];
  authStageIndex: number;
  advanceAuth: () => void;
  authorizePayload: () => Promise<void>;
  resetAuth: () => void;
  demoMode: boolean;
  setDemoMode: (v: boolean) => void;
  resetDemo: () => Promise<void>;
  cloudConnected: boolean;
  setCloudConnected: (v: boolean) => void;
  utcTime: string;
  /** Index of the waypoint the scout is flying to. */
  scoutLeg: number;
  /** The whole-area search, or null while the scout flies its usual route (demo mode only). */
  areaSearch: AreaSearch | null;
  startAreaSearch: () => void;
  /** Back to the usual route. Only from the ground, so the scout never cuts across the area. */
  endAreaSearch: () => void;
  connections: ConnectionStatus;
}

const rescueSessionKey = "aegis:rescue-session:v1";

export function normalizeRescueTarget(
  target: Partial<VerifiedRescueTarget> & Pick<VerifiedRescueTarget, "id">,
): VerifiedRescueTarget {
  const simulated =
    target.simulatedLocation ??
    (target.locationSource ? target.locationSource === "simulated" : true);
  return {
    id: target.id,
    detectionId: target.detectionId ?? target.id,
    trackId: target.trackId ?? target.id,
    confidence: Number(target.confidence ?? 0),
    activity: target.activity ?? "no_track_available",
    lat: Number(target.lat ?? 0),
    lng: Number(target.lng ?? 0),
    accuracyMeters: typeof target.accuracyMeters === "number" ? target.accuracyMeters : null,
    locationTimestamp: target.locationTimestamp ?? new Date().toISOString(),
    locationSource: target.locationSource ?? (simulated ? "simulated" : "device_gps"),
    operatorConfirmed: target.operatorConfirmed ?? false,
    simulatedLocation: simulated,
    status: target.status ?? "VERIFIED",
    ...(target.payloadKind ? { payloadKind: target.payloadKind } : {}),
    ...(target.payloadId ? { payloadId: target.payloadId } : {}),
    ...(target.supplyMissionId ? { supplyMissionId: target.supplyMissionId } : {}),
    ...(target.commandId ? { commandId: target.commandId } : {}),
    ...(target.payloadName ? { payloadName: target.payloadName } : {}),
    ...(target.quantity != null ? { quantity: Number(target.quantity) } : {}),
    ...(target.unitWeightKg != null ? { unitWeightKg: Number(target.unitWeightKg) } : {}),
    ...(target.totalWeightKg != null ? { totalWeightKg: Number(target.totalWeightKg) } : {}),
    ...(target.capacityKg != null ? { capacityKg: Number(target.capacityKg) } : {}),
    ...(target.authorizedAt ? { authorizedAt: target.authorizedAt } : {}),
    ...(target.authorizationExpiresAt
      ? { authorizationExpiresAt: target.authorizationExpiresAt }
      : {}),
    ...(target.dispatchedAt ? { dispatchedAt: target.dispatchedAt } : {}),
    ...(target.deliveredAt ? { deliveredAt: target.deliveredAt } : {}),
    ...(target.failureReason ? { failureReason: target.failureReason } : {}),
    ...(typeof target.photo === "string" && target.photo.startsWith("data:image/")
      ? { photo: target.photo }
      : {}),
    ...(target.assessment?.situation ? { assessment: target.assessment } : {}),
  };
}

const MissionContext = createContext<MissionContextValue | null>(null);

function fmtClock(d: Date) {
  return d.toISOString().slice(11, 19);
}

/**
 * Applies a supply-mission response to a rescue target. The response's own `id` is the supply
 * mission's id, so it must never replace the target's id (that broke the demo flow after authorize).
 */
function mergeSupplyUpdate(
  target: VerifiedRescueTarget,
  update: object,
  status: VerifiedRescueTarget["status"],
): VerifiedRescueTarget {
  const { id: supplyMissionId, ...fields } = update as Record<string, unknown>;
  return {
    ...target,
    ...(fields as Partial<VerifiedRescueTarget>),
    id: target.id,
    supplyMissionId: target.supplyMissionId ?? String(supplyMissionId),
    status,
  };
}

export function MissionProvider({ children }: { children: ReactNode }) {
  const configuredDemo = runtimeConfig.defaultDataMode === "demo";
  const [telemetry, setTelemetry] = useState<Telemetry>(
    configuredDemo ? INITIAL_TELEMETRY : UNAVAILABLE_TELEMETRY,
  );
  const [missionState, applyMissionState] = useState<MissionState>(
    configuredDemo ? "ACTIVE" : "IDLE",
  );
  const [detections, setDetections] = useState<Detection[]>(
    configuredDemo ? [...resources.initialDetections] : [],
  );
  const [selectedTargetId, setSelectedTargetId] = useState("TGT-0842");
  const [alerts, setAlerts] = useState<AlertItem[]>(
    configuredDemo ? [...resources.initialAlerts] : [],
  );
  const [payloads, setPayloads] = useState<Payload[]>([...resources.payloads]);
  const [authStageIndex, setAuthStageIndex] = useState(3);
  const [demoMode] = useState(configuredDemo);
  const setDemoMode = useCallback((_value: boolean) => undefined, []);
  const [cloudConnected, setCloudConnected] = useState(configuredDemo);
  const [socketConnected, setSocketConnected] = useState(false);
  const [utcTime, setUtcTime] = useState("--:--:--");
  const [scoutLeg, setScoutLeg] = useState(INITIAL_LEG);
  const [areaSearch, setAreaSearch] = useState<AreaSearch | null>(null);
  const [rescueTimeline, setRescueTimeline] = useState<
    { t: string; label: string; detail: string }[]
  >([]);
  const [verifiedRescueTargets, setVerifiedRescueTargets] = useState<VerifiedRescueTarget[]>([]);
  const [fleet, setFleet] = useState<FleetState | null>(null);
  const rescueSessionReady = useRef(false);
  const alertSeq = useRef(2042);
  const demoSnapshot = useRef<DemoTick>({
    telemetry: INITIAL_TELEMETRY,
    detections: [...resources.initialDetections],
    leg: INITIAL_LEG,
    search: null,
  });
  const targetsRef = useRef(verifiedRescueTargets);
  targetsRef.current = verifiedRescueTargets;

  const clearAreaSearch = useCallback(() => {
    // It is standing at base, so the usual route starts from its first waypoint.
    demoSnapshot.current = { ...demoSnapshot.current, search: null, leg: 1 };
    setAreaSearch(null);
    setScoutLeg(1);
  }, []);
  const setMissionState = useCallback(
    (state: MissionState) => {
      // Taking off again after a finished search means going back to the usual route.
      if (state === "ACTIVE" && demoSnapshot.current.search?.phase === "DONE") clearAreaSearch();
      applyMissionState(state);
    },
    [clearAreaSearch],
  );
  const startAreaSearch = useCallback(() => {
    const search = beginAreaSearch(demoSnapshot.current.telemetry, {
      home: resources.home,
      area: resources.geofence,
      noFlyZone: resources.noFlyZone,
      altitude: Math.min(AREA_SEARCH_ALTITUDE, readOperatorSettings().maxAltitude),
    });
    demoSnapshot.current = { ...demoSnapshot.current, search };
    setAreaSearch(search);
    applyMissionState("ACTIVE");
  }, []);
  const endAreaSearch = useCallback(() => {
    const phase = demoSnapshot.current.search?.phase;
    if (phase !== "AT_BASE" && phase !== "DONE") return;
    clearAreaSearch();
    applyMissionState("ACTIVE");
  }, [clearAreaSearch]);

  useEffect(() => {
    if (!demoMode) {
      sessionStorage.removeItem(rescueSessionKey);
      rescueSessionReady.current = true;
      return;
    }
    try {
      const saved = sessionStorage.getItem(rescueSessionKey);
      if (saved) {
        const parsed = JSON.parse(saved) as {
          alerts?: AlertItem[];
          targets?: (Partial<VerifiedRescueTarget> & Pick<VerifiedRescueTarget, "id">)[];
        };
        if (parsed.alerts?.length)
          setAlerts((current) => [
            ...parsed.alerts!.filter(
              (savedAlert) => !current.some((item) => item.id === savedAlert.id),
            ),
            ...current,
          ]);
        if (parsed.targets?.length)
          setVerifiedRescueTargets(parsed.targets.map(normalizeRescueTarget));
      }
    } catch {
      sessionStorage.removeItem(rescueSessionKey);
    }
    const readyTimer = window.setTimeout(() => {
      rescueSessionReady.current = true;
    }, 0);
    return () => window.clearTimeout(readyTimer);
  }, [demoMode]);

  useEffect(() => {
    if (!demoMode || !rescueSessionReady.current) return;
    sessionStorage.setItem(
      rescueSessionKey,
      JSON.stringify({ alerts: alerts.slice(0, 60), targets: verifiedRescueTargets }),
    );
  }, [alerts, demoMode, verifiedRescueTargets]);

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
      setScoutLeg(next.leg);
      setAreaSearch(next.search);
      if (next.search?.phase === "DONE") applyMissionState("IDLE");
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
      onSupplyMission: () => {
        void rescueSupplyService
          .list(resources.mission.id)
          .then((targets) => setVerifiedRescueTargets(targets.map(normalizeRescueTarget)))
          .catch(() => undefined);
      },
      onAlert: () => {
        void alertService
          .list(resources.mission.id)
          .then(setAlerts)
          .catch(() => undefined);
      },
    });
  }, [demoMode]);

  const acknowledgeAlert = useCallback(async (id: string) => {
    await alertService.acknowledge(id);
    setAlerts(await alertService.list(resources.mission.id));
  }, []);

  const upsertRescueDetection = useCallback(
    (detection: RescueDetection, location: RescueLocation) => {
      const mapped: Detection = {
        id: detection.trackId,
        label: detection.objectType === "person" ? "Human" : "Animal",
        confidence: detection.confidence * 100,
        status: "TRACKING",
        priority: detection.objectType === "person" ? "HIGH" : "MEDIUM",
        firstSeen: detection.timestamp,
        lastSeen: detection.timestamp,
        trackedSec: 0,
        lat: location.lat,
        lng: location.lng,
        box: { x: 0, y: 0, w: 0, h: 0 },
        history: [{ t: detection.timestamp.slice(11, 19), confidence: detection.confidence * 100 }],
      };
      setDetections((current) => {
        const prior = current.find((item) => item.id === mapped.id);
        if (!prior) return [mapped, ...current];
        return current.map((item) =>
          item.id === mapped.id
            ? {
                ...item,
                confidence: mapped.confidence,
                lastSeen: mapped.lastSeen,
                lat: mapped.lat,
                lng: mapped.lng,
                history: [...item.history, ...mapped.history].slice(-20),
              }
            : item,
        );
      });
    },
    [],
  );

  const recordRescueDecision = useCallback((detection: RescueDetection, decision: string) => {
    const label = decision.replaceAll("_", " ").toUpperCase();
    setRescueTimeline((events) => [
      ...events,
      {
        t: detection.timestamp.slice(11, 19),
        label: `RESCUE DETECTION - ${label}`,
        detail: `${detection.trackId}, ${(detection.confidence * 100).toFixed(1)}% confidence, ${detection.activity.replaceAll("_", " ")}.`,
      },
    ]);
  }, []);

  const confirmRescueTarget = useCallback(
    (
      detection: RescueDetection,
      location: RescueLocation,
      assessment?: NeedsAssessment,
      photo?: string,
      assignedId?: string,
    ) => {
      const known = targetsRef.current;
      const targetId =
        assignedId ??
        known.find((item) => item.detectionId === detection.detectionId)?.id ??
        rescueIdFor(
          detection.trackId,
          known.map((item) => item.id),
        );
      const target: VerifiedRescueTarget = {
        id: targetId,
        detectionId: detection.detectionId,
        trackId: detection.trackId,
        confidence: detection.confidence * 100,
        activity: detection.activity,
        lat: location.lat,
        lng: location.lng,
        accuracyMeters: location.accuracyMeters,
        locationTimestamp: location.timestamp,
        locationSource: location.source,
        operatorConfirmed: location.operatorConfirmed,
        simulatedLocation: location.source === "simulated",
        status: "VERIFIED",
        ...(assessment ? { assessment } : {}),
        ...(photo ? { photo } : {}),
      };
      setVerifiedRescueTargets((current) => {
        const existing = current.some((item) => item.detectionId === target.detectionId);
        return existing
          ? current.map((item) =>
              item.detectionId === target.detectionId ? { ...item, ...target } : item,
            )
          : [target, ...current];
      });
      pushAlert({
        severity: "CRITICAL",
        title: "RESCUE ALERT - OPERATOR VERIFIED",
        message: `Person detected and operator verified. Confidence ${target.confidence.toFixed(1)}%. ${location.source === "simulated" ? "SIMULATED LOCATION." : `DEVICE LOCATION (±${Math.round(location.accuracyMeters ?? 0)} m).`}`,
        category: "Detection",
        coords: `${location.lat.toFixed(4)} N, ${location.lng.toFixed(4)} E`,
        status: "CREATED",
        rescueTargetId: target.id,
      });
      return target.id;
    },
    [pushAlert],
  );

  const createRescueSupplyMission = useCallback(
    async (targetId: string, payloadKind: RescuePayloadKind, quantity: number) => {
      const target = verifiedRescueTargets.find((item) => item.id === targetId);
      if (!target) throw new Error("Verified rescue target not found");
      const payloadByKind: Record<RescuePayloadKind, string> = {
        medicine: "PL-01",
        food: "PL-02",
        rescue_kit: "PL-03",
      };
      const payloadId = payloadByKind[payloadKind];
      const created = await rescueSupplyService.create({
        missionId: resources.mission.id,
        detectionId: target.detectionId,
        targetId,
        payloadId,
        payloadKind,
        quantity,
        confidence: target.confidence,
        location: {
          lat: target.lat,
          lng: target.lng,
          accuracyMeters: target.accuracyMeters,
          timestamp: target.locationTimestamp,
          source: target.locationSource,
          operatorConfirmed: target.operatorConfirmed,
        },
      });
      setVerifiedRescueTargets((current) =>
        current.map((item) =>
          item.id === targetId
            ? {
                ...item,
                payloadKind,
                payloadId,
                quantity,
                supplyMissionId: created.id,
                status: "PENDING",
              }
            : item,
        ),
      );
      setRescueTimeline((events) => [
        ...events,
        {
          t: fmtClock(new Date()),
          label: "SUPPLY MISSION CREATED",
          detail: `${quantity} × ${payloadKind.replaceAll("_", " ")} assigned to ${targetId} at a ${target.simulatedLocation ? "simulated" : "device-captured"} location.`,
        },
      ]);
    },
    [verifiedRescueTargets],
  );

  const authorizeRescueDelivery = useCallback(
    async (targetId: string, justification?: string) => {
      const target = verifiedRescueTargets.find((item) => item.id === targetId);
      if (!target?.payloadId || !target.supplyMissionId)
        throw new Error("Create the supply mission before authorization");
      const authorization = await rescueSupplyService.authorize(
        target.supplyMissionId,
        justification,
      );
      setVerifiedRescueTargets((current) =>
        current.map((item) =>
          item.id === targetId ? mergeSupplyUpdate(item, authorization, "AUTHORIZED") : item,
        ),
      );
      setRescueTimeline((events) => [
        ...events,
        {
          t: fmtClock(new Date()),
          label: "SUPPLY MISSION AUTHORIZED",
          detail: `${target.payloadKind?.replaceAll("_", " ")} mission authorized for ${targetId}.`,
        },
      ]);
    },
    [verifiedRescueTargets],
  );

  const dispatchRescueDelivery = useCallback(
    async (targetId: string) => {
      const target = verifiedRescueTargets.find((item) => item.id === targetId);
      if (!target?.supplyMissionId) throw new Error("Supply mission not found");
      const dispatched = await rescueSupplyService.dispatch(target.supplyMissionId);
      setVerifiedRescueTargets((current) =>
        current.map((item) =>
          item.id === targetId ? mergeSupplyUpdate(item, dispatched, "DISPATCHED") : item,
        ),
      );
      setRescueTimeline((events) => [
        ...events,
        {
          t: fmtClock(new Date()),
          label: "SIMULATED SUPPLY DISPATCHED",
          detail: `Supply mission dispatched to ${targetId}.`,
        },
      ]);
    },
    [verifiedRescueTargets],
  );

  const completeRescueDelivery = useCallback(
    async (targetId: string) => {
      const target = verifiedRescueTargets.find((item) => item.id === targetId);
      if (!target?.supplyMissionId) throw new Error("Supply mission not found");
      const delivered = await rescueSupplyService.complete(
        target.supplyMissionId,
        target.commandId,
      );
      setVerifiedRescueTargets((current) =>
        current.map((item) =>
          item.id === targetId ? mergeSupplyUpdate(item, delivered, "DELIVERED") : item,
        ),
      );
      setRescueTimeline((events) => [
        ...events,
        {
          t: fmtClock(new Date()),
          label: "SIMULATED SUPPLY DELIVERY CONFIRMED",
          detail: `${target.payloadKind?.replaceAll("_", " ")} delivered to ${targetId}.`,
        },
      ]);
      pushAlert({
        severity: "INFO",
        title: "SIMULATED SUPPLY DELIVERY CONFIRMED",
        message: `Delivery completed for ${targetId}.`,
        category: "Payload",
        coords: `${target.lat.toFixed(4)} N, ${target.lng.toFixed(4)} E`,
        status: "RESOLVED",
        rescueTargetId: targetId,
      });
    },
    [pushAlert, verifiedRescueTargets],
  );

  const hydrateRescueWorkflow = useCallback(async () => {
    const [targetRecords, authoritativeAlerts] = await Promise.all([
      rescueSupplyService.list(resources.mission.id),
      alertService.list(resources.mission.id),
    ]);
    const targets = targetRecords.map(normalizeRescueTarget);
    setVerifiedRescueTargets((current) =>
      targets.map((remote) => {
        const local = current.find((item) => item.detectionId === remote.detectionId);
        // The needs assessment and snapshot are made in this browser; keep them across server
        // refreshes (live mode does not store them on the server).
        const withAssessment = {
          ...remote,
          ...(local?.assessment ? { assessment: local.assessment } : {}),
          ...(!remote.photo && local?.photo ? { photo: local.photo } : {}),
        };
        if (!local || !remote.simulatedLocation || local.simulatedLocation) return withAssessment;
        return {
          ...withAssessment,
          lat: local.lat,
          lng: local.lng,
          accuracyMeters: local.accuracyMeters,
          locationTimestamp: local.locationTimestamp,
          locationSource: local.locationSource,
          operatorConfirmed: local.operatorConfirmed,
          simulatedLocation: local.simulatedLocation,
        };
      }),
    );
    setAlerts(
      authoritativeAlerts.map((alert) => {
        const rescueTargetId = targets.find(
          (target) => target.detectionId === alert.detectionId,
        )?.id;
        return { ...alert, ...(rescueTargetId ? { rescueTargetId } : {}) };
      }),
    );
  }, []);

  // The courier drone flies on the server. Poll it quickly while it is busy, and refresh the
  // rescue targets whenever it drops a kit so every page sees the delivery.
  useEffect(() => {
    if (!demoMode) return;
    let cancelled = false;
    let timer: number | undefined;
    let lastSignature = "";
    const poll = async () => {
      let busy = false;
      if (authToken.get()) {
        try {
          const next = await fleetService.get();
          if (cancelled) return;
          setFleet(next);
          if (next.available) {
            busy = next.courier.phase !== "AT_BASE" || next.courier.queued.length > 0;
            const signature = `${next.courier.phase}|${next.courier.stops
              .map((stop) => `${stop.supplyMissionId}:${stop.status}`)
              .join(",")}`;
            if (signature !== lastSignature) {
              lastSignature = signature;
              void hydrateRescueWorkflow().catch(() => undefined);
            }
          }
        } catch {
          // The API may be restarting; try again on the next tick.
        }
      }
      if (!cancelled) timer = window.setTimeout(poll, busy ? 700 : 2500);
    };
    void poll();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [demoMode, hydrateRescueWorkflow]);

  const advanceAuth = useCallback(() => setAuthStageIndex((i) => Math.min(i + 1, 5)), []);
  const resetAuth = useCallback(() => {
    setAuthStageIndex(3);
    setPayloads((prev) =>
      prev.map((p) => (p.id === "PL-01" ? { ...p, status: "READY", mechanism: "LOCKED" } : p)),
    );
  }, []);

  const resetDemo = useCallback(async () => {
    await apiRequest("/demo/reset", { method: "POST" });
    resetDemoRandom();
    // The server forgot every rescue; so must this screen.
    setVerifiedRescueTargets([]);
    setRescueTimeline([]);
    void fleetService
      .get()
      .then(setFleet)
      .catch(() => undefined);
    const snapshot: DemoTick = {
      telemetry: INITIAL_TELEMETRY,
      detections: [...resources.initialDetections],
      leg: INITIAL_LEG,
      search: null,
    };
    demoSnapshot.current = snapshot;
    alertSeq.current = 2042;
    setTelemetry(snapshot.telemetry);
    setDetections(snapshot.detections);
    setScoutLeg(snapshot.leg);
    setAreaSearch(null);
    setAlerts([...resources.initialAlerts]);
    setPayloads([...resources.payloads]);
    applyMissionState("ACTIVE");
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
          status: "CREATED",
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

  const searchRoute = areaSearch?.plan.route;
  const leg = !areaSearch
    ? scoutLeg
    : areaSearch.phase === "DONE"
      ? areaSearch.plan.route.length
      : areaSearch.leg;
  const waypoints = useMemo(
    () => markWaypoints(searchRoute ?? resources.waypoints, leg),
    [leg, searchRoute],
  );

  const value: MissionContextValue = {
    sourceMode: runtimeConfig.defaultDataMode,
    mission: resources.mission,
    drone: resources.drone,
    operator: resources.operator,
    home: resources.home,
    waypoints,
    geofence: resources.geofence,
    noFlyZone: resources.noFlyZone,
    missionHistory: resources.missionHistory,
    rescueTimeline,
    verifiedRescueTargets,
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
    upsertRescueDetection,
    recordRescueDecision,
    confirmRescueTarget,
    createRescueSupplyMission,
    authorizeRescueDelivery,
    dispatchRescueDelivery,
    completeRescueDelivery,
    hydrateRescueWorkflow,
    fleet,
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
    scoutLeg,
    areaSearch,
    startAreaSearch,
    endAreaSearch,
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
