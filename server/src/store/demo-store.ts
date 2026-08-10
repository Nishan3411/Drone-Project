import { randomUUID } from "node:crypto";
import { hashSync } from "bcryptjs";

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
    },
    {
      id: "CMD-201",
      email: "commander@aegis.local",
      passwordHash: hashSync("AegisDemo!2026", 10),
      displayName: "Cpt. R. Deshmukh",
      role: "commander" as Role,
      status: "ACTIVE" as const,
    },
    {
      id: "OBS-101",
      email: "observer@aegis.local",
      passwordHash: hashSync("AegisDemo!2026", 10),
      displayName: "Anita Observer",
      role: "observer" as Role,
      status: "ACTIVE" as const,
    },
    {
      id: "ADM-001",
      email: "admin@aegis.local",
      passwordHash: hashSync("AegisDemo!2026", 10),
      displayName: "System Administrator",
      role: "admin" as Role,
      status: "ACTIVE" as const,
    },
  ] as DemoUser[],
  drones: [
    {
      id: "AEGIS-D01",
      name: "Aegis One",
      model: "SIH Prototype",
      firmware: "AEGIS-FC 4.2.1",
      status: "CONNECTED",
    },
  ],
  missions: [initialMission()],
  waypoints: initialWaypoints(),
  alerts: [] as Record<string, unknown>[],
  detections: [] as Record<string, unknown>[],
  commands: [] as Record<string, unknown>[],
  events: [] as Record<string, unknown>[],
  authorizations: [] as Record<string, unknown>[],
  rescueSupplyMissions: [] as Record<string, unknown>[],
  deliveryEvidence: [] as Record<string, unknown>[],
  auditEvents: [] as Record<string, unknown>[],
};

export function resetDemoStore() {
  demoStore.missions = [initialMission()];
  demoStore.waypoints = initialWaypoints();
  demoStore.alerts.length = 0;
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
