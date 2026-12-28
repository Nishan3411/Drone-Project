import { randomUUID } from "node:crypto";
import { hashSync } from "bcryptjs";

const DEMO_EPOCH = Date.now(); // fixed per process so every reset is byte-identical

export type Role = "unassigned" | "observer" | "operator" | "commander" | "admin";
export interface DemoUser {
  id: string;
  email: string;
  passwordHash: string;
  displayName: string;
  role: Role;
  status:
    | "PENDING_EMAIL_VERIFICATION"
    | "EMAIL_VERIFIED"
    | "ACTIVE"
    | "SUSPENDED"
    | "DISABLED"
    | "LOCKED";
  emailVerifiedAt?: string;
}

const initialMission = () => ({
  id: "AG-2026-042",
  droneId: "AEGIS-D01",
  commanderId: "CMD-201",
  name: "Medical Delivery Sortie",
  type: "Emergency Medical Delivery",
  operationArea: "Ahmedabad Sector 07",
  status: "ACTIVE",
  progress: 0.42,
  startedAt: new Date().toISOString(),
});

const initialWaypoints = () => [
  {
    id: "HOME",
    missionId: "AG-2026-042",
    sequence: 0,
    name: "HOME / BASE",
    kind: "HOME",
    lat: 23.0148,
    lng: 72.5602,
    altitude: 0,
    status: "COMPLETE",
  },
  {
    id: "WP-01",
    missionId: "AG-2026-042",
    sequence: 1,
    name: "Ascent Gate",
    kind: "WAYPOINT",
    lat: 23.0169,
    lng: 72.5641,
    altitude: 80,
    status: "COMPLETE",
  },
  {
    id: "WP-02",
    missionId: "AG-2026-042",
    sequence: 2,
    name: "Corridor North",
    kind: "WAYPOINT",
    lat: 23.0194,
    lng: 72.5668,
    altitude: 84,
    status: "CURRENT",
  },
];

export const demoStore = {
  users: [
    {
      id: "OPS-114",
      email: "operator@aegis.local",
      passwordHash: hashSync("AegisDemo!2026", 10),
      displayName: "Rahul Operator",
      role: "operator" as Role,
      status: "ACTIVE" as const,
      emailVerifiedAt: "2026-08-01T00:00:00.000Z",
    },
    {
      id: "CMD-201",
      email: "commander@aegis.local",
      passwordHash: hashSync("AegisDemo!2026", 10),
      displayName: "Cpt. R. Deshmukh",
      role: "commander" as Role,
      status: "ACTIVE" as const,
      emailVerifiedAt: "2026-08-01T00:00:00.000Z",
    },
    {
      id: "OBS-101",
      email: "observer@aegis.local",
      passwordHash: hashSync("AegisDemo!2026", 10),
      displayName: "Anita Observer",
      role: "observer" as Role,
      status: "ACTIVE" as const,
      emailVerifiedAt: "2026-08-01T00:00:00.000Z",
    },
    {
      id: "ADM-001",
      email: "admin@aegis.local",
      passwordHash: hashSync("AegisDemo!2026", 10),
      displayName: "System Administrator",
      role: "admin" as Role,
      status: "ACTIVE" as const,
      emailVerifiedAt: "2026-08-01T00:00:00.000Z",
    },
  ] as DemoUser[],
  drones: [
    {
      id: "AEGIS-D01",
      name: "Aegis Scout",
      model: "SIH Prototype",
      firmware: "AEGIS-FC 4.2.1",
      status: "CONNECTED",
      role: "SCOUT",
    },
    {
      id: "AEGIS-D02",
      name: "Aegis Courier",
      model: "SIH Prototype · 10 kg payload bay",
      firmware: "AEGIS-FC 4.2.1",
      status: "CONNECTED",
      role: "DELIVERY",
    },
  ],
  missions: [initialMission()],
  waypoints: initialWaypoints(),
  alerts: initialAlerts(),
  detections: [] as Record<string, unknown>[],
  commands: [] as Record<string, unknown>[],
  events: [] as Record<string, unknown>[],
  authorizations: [] as Record<string, unknown>[],
  rescueSupplyMissions: [] as Record<string, unknown>[],
  deliveryEvidence: [] as Record<string, unknown>[],
  auditEvents: [] as Record<string, unknown>[],
};

/** Seeded so the Alert Center tells a story from the first click (times are relative to now). */
function initialAlerts(): Record<string, unknown>[] {
  const ago = (minutes: number) => new Date(DEMO_EPOCH - minutes * 60_000).toISOString();
  const base = { missionId: "AG-2026-042", createdBy: "SYSTEM", createdByRole: "system" };
  return [
    {
      ...base,
      id: "ALR-2041",
      severity: "HIGH",
      category: "Detection",
      title: "POSSIBLE PERSON DETECTED",
      message: "AI flagged a possible person (94.8%). Operator verification required.",
      latitude: 23.0225,
      longitude: 72.5714,
      confidence: 94.8,
      activity: "Stationary",
      status: "CREATED",
      createdAt: ago(2),
    },
    {
      ...base,
      id: "ALR-2040",
      severity: "WARNING",
      category: "Navigation",
      title: "GEOFENCE WARNING",
      message: "Drone approaching Zone B boundary (68 m).",
      latitude: 23.0212,
      longitude: 72.5698,
      status: "CREATED",
      createdAt: ago(3),
    },
    {
      ...base,
      id: "ALR-2039",
      severity: "INFO",
      category: "Payload",
      title: "PAYLOAD READY",
      message: "Medical Kit #01 armed and verified.",
      latitude: 23.0196,
      longitude: 72.5671,
      status: "RESOLVED",
      createdAt: ago(5),
    },
    {
      ...base,
      id: "ALR-2038",
      severity: "INFO",
      category: "System",
      title: "MISSION STARTED",
      message: "Autonomous flight initiated in AUTO mode.",
      latitude: 23.0148,
      longitude: 72.5602,
      status: "RESOLVED",
      createdAt: ago(9),
    },
  ];
}

export function resetDemoStore() {
  demoStore.missions = [initialMission()];
  demoStore.waypoints = initialWaypoints();
  demoStore.alerts.splice(0, demoStore.alerts.length, ...initialAlerts());
  demoStore.detections.length = 0;
  demoStore.commands.length = 0;
  demoStore.events.length = 0;
  demoStore.authorizations.length = 0;
  demoStore.rescueSupplyMissions.length = 0;
  demoStore.deliveryEvidence.length = 0;
  demoStore.auditEvents.length = 0;
}

export function appendEvent(missionId: string, type: string, payload: unknown, actorId?: string) {
  const event = {
    id: randomUUID(),
    missionId,
    type,
    payload,
    actorId,
    occurredAt: new Date().toISOString(),
  };
  demoStore.events.unshift(event);
  return event;
}
