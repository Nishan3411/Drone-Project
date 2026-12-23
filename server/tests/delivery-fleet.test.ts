import supertest from "supertest";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import {
  COURIER_ID,
  DROP_MS,
  FLEET_BASE,
  LOAD_MS,
  legDurationMs,
  resetFleet,
  setFleetClock,
} from "../src/services/delivery-fleet";
import { demoStore } from "../src/store/demo-store";

const PEOPLE = [
  { id: "DET-A", track: "Person #01", lat: 23.0225, lng: 72.5714 },
  { id: "DET-B", track: "Person #02", lat: 23.0229, lng: 72.5719 },
];

describe("two-drone scout and courier workflow", () => {
  const app = createApp();
  const agent = supertest.agent(app);
  let clock = 1_000_000;

  beforeAll(async () => {
    const login = await supertest(app).post("/api/auth/login").send({
      email: "commander@aegis.local",
      password: "AegisDemo!2026",
    });
    agent.set("Authorization", `Bearer ${login.body.data.token}`);
  });
  beforeEach(() => {
    demoStore.detections.length = 0;
    demoStore.alerts.length = 0;
    demoStore.events.length = 0;
    demoStore.rescueSupplyMissions.length = 0;
    demoStore.deliveryEvidence.length = 0;
    clock = 1_000_000;
    resetFleet();
    setFleetClock(() => clock);
  });
  afterEach(() => {
    resetFleet();
    setFleetClock();
  });

  /** Scout finds a person, operator confirms, commander plans and authorizes a rescue kit. */
  async function authorizedSupply(person: (typeof PEOPLE)[number], targetId: string) {
    const location = {
      lat: person.lat,
      lng: person.lng,
      accuracyMeters: 12,
      timestamp: new Date().toISOString(),
      source: "simulated" as const,
      operatorConfirmed: false,
    };
    await agent
      .post("/api/rescue-detections")
      .send({
        missionId: "AG-2026-042",
        location,
        detection: {
          detectionId: person.id,
          trackId: person.track,
          objectType: "person",
          classId: 0,
          className: "person",
          confidence: 0.95,
          needsReview: false,
          bbox: { x: 10, y: 20, width: 100, height: 200 },
          timestamp: new Date().toISOString(),
          frameId: "frame-1",
          source: "video",
          activity: "stationary",
          status: "awaiting_verification",
        },
      })
      .expect(201);
    await agent
      .post(`/api/rescue-detections/${person.id}/verify`)
      .send({ decision: "confirmed_person" })
      .expect(200);
    const planned = await agent
      .post("/api/rescue-supply-missions")
      .send({
        missionId: "AG-2026-042",
        detectionId: person.id,
        targetId,
        payloadId: "PL-03",
        payloadKind: "rescue_kit",
        quantity: 1,
        confidence: 95,
        location,
      })
      .expect(201);
    await agent.post(`/api/rescue-supply-missions/${planned.body.data.id}/authorize`).expect(200);
    return String(planned.body.data.id);
  }

  const fleet = async () => (await agent.get("/api/fleet").expect(200)).body.data;
  const supply = (id: string) => demoStore.rescueSupplyMissions.find((m) => m.id === id)!;

  it("loads both kits in one sortie, delivers each at its GPS point and returns to base", async () => {
    const first = await authorizedSupply(PEOPLE[0]!, "RESCUE-01");
    const second = await authorizedSupply(PEOPLE[1]!, "RESCUE-02");

    const idle = await fleet();
    expect(idle.scout.id).toBe("AEGIS-D01");
    expect(idle.courier).toMatchObject({ id: COURIER_ID, phase: "AT_BASE", payloadKg: 0 });

    await agent.post(`/api/rescue-supply-missions/${first}/dispatch`).expect(200);
    await agent.post(`/api/rescue-supply-missions/${second}/dispatch`).expect(200);
    expect(supply(first).assignedDroneId).toBe(COURIER_ID);

    const loading = await fleet();
    expect(loading.courier.phase).toBe("LOADING");
    expect(loading.courier.stops.map((s: { targetId: string }) => s.targetId)).toEqual([
      "RESCUE-01",
      "RESCUE-02",
    ]);

    clock += LOAD_MS + 10;
    const enRoute = await fleet();
    expect(enRoute.courier.phase).toBe("EN_ROUTE");
    expect(enRoute.courier.payloadKg).toBe(6);
    expect(enRoute.courier.stops[0].etaSeconds).toBeGreaterThan(0);
    expect(supply(first).status).toBe("DISPATCHED");

    const outbound = legDurationMs(FLEET_BASE, PEOPLE[0]!);
    clock += outbound / 2;
    const midway = await fleet();
    expect(midway.courier.lat).toBeGreaterThan(FLEET_BASE.lat);
    expect(midway.courier.lat).toBeLessThan(PEOPLE[0]!.lat);

    clock += outbound / 2 + DROP_MS + 10;
    await fleet();
    expect(supply(first).status).toBe("DELIVERED");
    expect(supply(first).deliveredBy).toBe(COURIER_ID);
    expect(supply(second).status).toBe("DISPATCHED");

    clock += legDurationMs(PEOPLE[0]!, PEOPLE[1]!) + DROP_MS + 10;
    const returning = await fleet();
    expect(supply(second).status).toBe("DELIVERED");
    expect(returning.courier.phase).toBe("RETURNING");
    expect(returning.courier.payloadKg).toBe(0);

    clock += legDurationMs(PEOPLE[1]!, FLEET_BASE) + 10;
    const home = await fleet();
    expect(home.courier.phase).toBe("AT_BASE");
    expect(home.courier.sorties).toBe(1);

    const targets = (await agent.get("/api/missions/AG-2026-042/rescue-targets").expect(200)).body
      .data;
    expect(targets.map((t: { status: string }) => t.status)).toEqual(["DELIVERED", "DELIVERED"]);
    expect(targets.every((t: { deliveredAt?: string }) => typeof t.deliveredAt === "string")).toBe(
      true,
    );
    expect(demoStore.deliveryEvidence).toHaveLength(2);
    expect(
      demoStore.alerts.filter((a) => String(a.title).startsWith("SUPPLIES DELIVERED")),
    ).toHaveLength(2);
    expect(demoStore.events.map((e) => e.type)).toEqual(
      expect.arrayContaining(["COURIER_DEPARTED", "SUPPLY_MISSION_DELIVERED", "COURIER_RETURNED"]),
    );
  });

  it("skips a kit the commander already confirmed by hand", async () => {
    const id = await authorizedSupply(PEOPLE[0]!, "RESCUE-01");
    await agent.post(`/api/rescue-supply-missions/${id}/dispatch`).expect(200);
    clock += LOAD_MS + 10;
    await fleet();
    await agent.post(`/api/rescue-supply-missions/${id}/complete`).send({}).expect(200);
    clock += legDurationMs(FLEET_BASE, PEOPLE[0]!) + DROP_MS + 10;
    const after = await fleet();
    expect(after.courier.phase).toBe("RETURNING");
    expect(demoStore.deliveryEvidence).toHaveLength(1);
  });
});
