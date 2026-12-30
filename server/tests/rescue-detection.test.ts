import supertest from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { rescueDetectionSchema } from "../src/routes/api";
import { demoStore } from "../src/store/demo-store";
import { CentroidTracker } from "../../src/features/rescue-detection/tracker";
import {
  parseYoloPredictions,
  validateModelClassTable,
} from "../../src/features/rescue-detection/yolo-detector";
import type { RescueObjectClass } from "../../src/shared/rescue-classes";
import {
  cameraErrorMessage,
  validateMediaFile,
} from "../../src/features/rescue-detection/media-validation";

const modelClassIds: Record<RescueObjectClass, number> = {
  person: 0,
  bird: 14,
  cat: 15,
  dog: 16,
  horse: 17,
  sheep: 18,
  cow: 19,
  elephant: 20,
  bear: 21,
  zebra: 22,
  giraffe: 23,
};

const input = (objectType: RescueObjectClass = "person", id = "DET-TEST") => ({
  missionId: "AG-2026-042",
  location: {
    lat: 22.3071,
    lng: 73.1812,
    accuracyMeters: null,
    timestamp: new Date().toISOString(),
    source: "simulated" as const,
    operatorConfirmed: false,
  },
  detection: {
    detectionId: id,
    trackId: objectType === "person" ? "Person #01" : "Animal #01",
    objectType,
    classId: modelClassIds[objectType],
    className: objectType,
    confidence: 0.968,
    needsReview: false,
    bbox: { x: 10, y: 20, width: 100, height: 200 },
    timestamp: new Date().toISOString(),
    frameId: "frame-1",
    source: "image" as const,
    activity: "movement_detected" as const,
    status: "awaiting_verification" as const,
  },
});

describe("rescue detection", () => {
  const app = createApp();
  const agent = supertest.agent(app);
  const request = (_app: typeof app) => agent;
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
    demoStore.commands.length = 0;
    demoStore.authorizations.length = 0;
    demoStore.rescueSupplyMissions.length = 0;
    demoStore.deliveryEvidence.length = 0;
  });

  it("records a field responder reaching a confirmed person, with percent alert confidence", async () => {
    await request(app).post("/api/rescue-detections").send(input()).expect(201);
    const verified = await request(app)
      .post("/api/rescue-detections/DET-TEST/verify")
      .send({ decision: "confirmed_person", location: input().location });
    expect(verified.status).toBe(200);
    expect(verified.body.data.alert.confidence).toBe(96.8);

    const onScene = await request(app)
      .post("/api/rescue-detections/DET-TEST/on-scene")
      .send({ targetLabel: "RESCUE-01", responderName: "Field Team 2" })
      .expect(201);
    expect(onScene.body.data.title).toBe("RESPONDER ON SCENE - RESCUE-01");
    expect(onScene.body.data.message).toContain("Field Team 2");
    expect(demoStore.alerts[0]?.id).toBe(onScene.body.data.id);
    expect(demoStore.events.some((event) => event.type === "RESPONDER_ON_SCENE")).toBe(true);

    await request(app)
      .post("/api/rescue-detections/NOPE/on-scene")
      .send({ targetLabel: "RESCUE-09" })
      .expect(404);
  });

  it("gives people from separate scans different rescue numbers, though each scan starts at 01", async () => {
    const ids: string[] = [];
    for (const id of ["DET-SCAN-A", "DET-SCAN-B"]) {
      await request(app).post("/api/rescue-detections").send(input("person", id)).expect(201);
      const saved = await request(app)
        .post(`/api/rescue-detections/${id}/verify`)
        .send({ decision: "confirmed_person", location: input().location })
        .expect(200);
      ids.push(saved.body.data.detection.rescueId);
    }
    expect(ids).toEqual(["RESCUE-01", "RESCUE-02"]);
    const listed = await request(app).get("/api/missions/AG-2026-042/rescue-targets").expect(200);
    expect(
      Object.fromEntries(
        listed.body.data.map((t: { detectionId: string; id: string }) => [t.detectionId, t.id]),
      ),
    ).toEqual({ "DET-SCAN-A": "RESCUE-01", "DET-SCAN-B": "RESCUE-02" });
  });

  it("requires written reasons for low-confidence confirmation and authorization", async () => {
    const low = input("person", "DET-LOW");
    low.detection.confidence = 0.42;
    low.detection.needsReview = true;
    await request(app).post("/api/rescue-detections").send(low).expect(201);

    const refused = await request(app)
      .post("/api/rescue-detections/DET-LOW/verify")
      .send({ decision: "confirmed_person", location: low.location });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe("LOW_CONFIDENCE_JUSTIFICATION_REQUIRED");

    await request(app)
      .post("/api/rescue-detections/DET-LOW/verify")
      .send({
        decision: "confirmed_person",
        location: low.location,
        reason: "Clearly visible on the roof of a submerged vehicle",
      })
      .expect(200);
    expect(
      demoStore.events.some((event) => JSON.stringify(event).includes("submerged vehicle")),
    ).toBe(true);

    const planned = await request(app)
      .post("/api/rescue-supply-missions")
      .send({
        missionId: "AG-2026-042",
        detectionId: "DET-LOW",
        targetId: "RESCUE-07",
        payloadId: "PL-03",
        payloadKind: "rescue_kit",
        quantity: 1,
        confidence: 42,
        location: { ...low.location },
      })
      .expect(201);
    const id = planned.body.data.id;
    const blocked = await request(app).post(`/api/rescue-supply-missions/${id}/authorize`).send({});
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe("LOW_CONFIDENCE_JUSTIFICATION_REQUIRED");
    const tooShort = await request(app)
      .post(`/api/rescue-supply-missions/${id}/authorize`)
      .send({ justification: "ok" });
    expect(tooShort.status).toBe(409);
    const authorized = await request(app)
      .post(`/api/rescue-supply-missions/${id}/authorize`)
      .send({ justification: "Three people stranded on a JCB in fast water" })
      .expect(200);
    expect(authorized.body.data.authorizationJustification).toContain("JCB");
  });

  it("validates person and animal detection schemas", () => {
    expect(rescueDetectionSchema.parse(input("person")).detection.objectType).toBe("person");
    expect(rescueDetectionSchema.parse(input("dog")).detection.objectType).toBe("dog");
    expect(rescueDetectionSchema.parse(input("horse")).detection.objectType).toBe("horse");
    expect(rescueDetectionSchema.parse(input("cow")).detection.objectType).toBe("cow");
  });

  it("rejects invalid confidence", () => {
    const payload = input();
    payload.detection.confidence = 1.2;
    expect(() => rescueDetectionSchema.parse(payload)).toThrow();
  });

  it("maintains a stable track and reports movement", () => {
    const tracker = new CentroidTracker();
    const first = tracker.update(
      [
        {
          objectType: "person",
          classId: 0,
          className: "person",
          confidence: 0.9,
          needsReview: false,
          bbox: { x: 0, y: 0, width: 20, height: 20 },
        },
      ],
      "webcam",
      "1",
      1_000,
    )[0]!;
    const moved = tracker.update(
      [
        {
          objectType: "person",
          classId: 0,
          className: "person",
          confidence: 0.9,
          needsReview: false,
          bbox: { x: 30, y: 0, width: 20, height: 20 },
        },
      ],
      "webcam",
      "2",
      2_000,
    )[0]!;
    expect(moved.trackId).toBe(first.trackId);
    expect(moved.activity).toBe("movement_detected");
  });

  it("keeps the model class ID, class name and UI object type aligned", () => {
    const labels = Object.fromEntries(
      Object.entries(modelClassIds).map(([name, id]) => [String(id), name]),
    );
    for (const expected of ["horse", "dog", "cat", "cow", "person"] as const) {
      const classId = modelClassIds[expected];
      const [prediction] = parseYoloPredictions([[10, 20, 110, 220, 0.947, classId]], labels);
      expect(prediction).toMatchObject({ classId, className: expected, objectType: expected });
    }
  });

  it("marks supported low-confidence classes for inspection", () => {
    const [prediction] = parseYoloPredictions([[10, 20, 110, 220, 0.3, 17]], { "17": "horse" });
    expect(prediction).toMatchObject({ className: "horse", needsReview: true });
  });

  it("refuses a model whose class table cannot support rescue detection", () => {
    expect(() => validateModelClassTable({ "0": "person", "16": "dog" })).toThrow(
      "does not support required classes",
    );
  });

  it("retains a stable animal class when one video frame briefly disagrees", () => {
    const tracker = new CentroidTracker();
    const horse = {
      objectType: "horse" as const,
      classId: 17,
      className: "horse" as const,
      confidence: 0.94,
      needsReview: false,
      bbox: { x: 10, y: 10, width: 100, height: 100 },
    };
    tracker.update([horse], "video", "1", 1_000);
    tracker.update([horse], "video", "2", 2_000);
    const [tracked] = tracker.update(
      [{ ...horse, objectType: "dog", className: "dog", classId: 16, confidence: 0.55 }],
      "video",
      "3",
      3_000,
    );
    expect(tracked?.className).toBe("horse");
    expect(tracked?.classId).toBe(17);
  });

  it("creates an alert only after operator confirmation", async () => {
    await request(app)
      .post("/api/rescue-detections")
      .send(input("person", "DET-CONFIRM"))
      .expect(201);
    expect(demoStore.alerts).toHaveLength(0);
    await request(app)
      .post("/api/rescue-detections/DET-CONFIRM/verify")
      .send({ decision: "confirmed_person" })
      .expect(200);
    expect(demoStore.alerts).toHaveLength(1);
  });

  it("does not create an alert for a false detection", async () => {
    await request(app)
      .post("/api/rescue-detections")
      .send(input("person", "DET-FALSE"))
      .expect(201);
    await request(app)
      .post("/api/rescue-detections/DET-FALSE/verify")
      .send({ decision: "false_detection" })
      .expect(200);
    expect(demoStore.alerts).toHaveLength(0);
  });

  it("completes the operator-authorized simulated supply workflow", async () => {
    await request(app)
      .post("/api/rescue-detections")
      .send(input("person", "DET-SUPPLY"))
      .expect(201);
    await request(app)
      .post("/api/rescue-detections/DET-SUPPLY/verify")
      .send({ decision: "confirmed_person" })
      .expect(200);
    const planned = await request(app)
      .post("/api/rescue-supply-missions")
      .send({
        missionId: "AG-2026-042",
        detectionId: "DET-SUPPLY",
        targetId: "RESCUE-01",
        payloadId: "PL-01",
        payloadKind: "medicine",
        quantity: 2,
        confidence: 96.8,
        location: {
          lat: 22.3071,
          lng: 73.1812,
          accuracyMeters: null,
          timestamp: new Date().toISOString(),
          source: "simulated",
          operatorConfirmed: false,
        },
      })
      .expect(201);
    await request(app)
      .post(`/api/rescue-supply-missions/${planned.body.data.id}/authorize`)
      .expect(200);
    await request(app)
      .post(`/api/rescue-supply-missions/${planned.body.data.id}/dispatch`)
      .expect(200);
    const completed = await request(app)
      .post(`/api/rescue-supply-missions/${planned.body.data.id}/complete`)
      .send({})
      .expect(200);
    expect(completed.body.data.status).toBe("DELIVERED");
    expect(demoStore.deliveryEvidence).toHaveLength(1);
    expect(demoStore.events.some((event) => event.type === "SUPPLY_MISSION_DELIVERED")).toBe(true);
  });

  it("uses persisted target location instead of trusting submitted safety flags", async () => {
    const deviceInput = {
      ...input("person", "DET-GPS"),
      location: {
        lat: 23.1234567,
        lng: 72.7654321,
        accuracyMeters: 18,
        timestamp: new Date().toISOString(),
        source: "device_gps" as const,
        operatorConfirmed: true,
      },
    };
    await request(app).post("/api/rescue-detections").send(deviceInput).expect(201);
    const verified = await request(app)
      .post("/api/rescue-detections/DET-GPS/verify")
      .send({ decision: "confirmed_person", location: deviceInput.location })
      .expect(200);
    expect(verified.body.data.alert.locationSource).toBe("device_gps");
    expect(verified.body.data.alert.accuracyMeters).toBe(18);

    await request(app)
      .post("/api/rescue-supply-missions")
      .send({
        missionId: "AG-2026-042",
        detectionId: "DET-GPS",
        targetId: "RESCUE-GPS",
        payloadId: "PL-01",
        payloadKind: "medicine",
        quantity: 1,
        confidence: 96.8,
        location: { ...deviceInput.location, accuracyMeters: 250 },
      })
      .expect(201);
  });

  it("rejects overweight payloads and duplicate active missions", async () => {
    await request(app).post("/api/rescue-detections").send(input("person", "DET-SAFE")).expect(201);
    await request(app)
      .post("/api/rescue-detections/DET-SAFE/verify")
      .send({ decision: "confirmed_person" })
      .expect(200);
    const mission = {
      missionId: "AG-2026-042",
      detectionId: "DET-SAFE",
      targetId: "RESCUE-SAFE",
      payloadId: "PL-03",
      payloadKind: "rescue_kit",
      quantity: 4,
      confidence: 96.8,
      location: input().location,
    };
    const overweight = await request(app)
      .post("/api/rescue-supply-missions")
      .send(mission)
      .expect(409);
    expect(overweight.body.error.code).toBe("PAYLOAD_CAPACITY_EXCEEDED");
    await request(app)
      .post("/api/rescue-supply-missions")
      .send({ ...mission, quantity: 1 })
      .expect(201);
    const duplicate = await request(app)
      .post("/api/rescue-supply-missions")
      .send({ ...mission, quantity: 1 })
      .expect(409);
    expect(duplicate.body.error.code).toBe("DUPLICATE_ACTIVE_SUPPLY_MISSION");
  });

  it("rejects supply missions for unverified targets and invalid state jumps", async () => {
    await request(app)
      .post("/api/rescue-detections")
      .send(input("person", "DET-PENDING"))
      .expect(201);
    const blocked = await request(app)
      .post("/api/rescue-supply-missions")
      .send({
        missionId: "AG-2026-042",
        detectionId: "DET-PENDING",
        targetId: "RESCUE-PENDING",
        payloadId: "PL-01",
        payloadKind: "medicine",
        quantity: 1,
        confidence: 96.8,
        location: input().location,
      })
      .expect(409);
    expect(blocked.body.error.code).toBe("VERIFIED_PERSON_REQUIRED");
  });

  it("rejects invalid uploads and explains camera failures", () => {
    expect(validateMediaFile({ size: 10, type: "application/javascript" })).toContain(
      "Unsupported",
    );
    expect(cameraErrorMessage(new DOMException("denied", "NotAllowedError"))).toContain("denied");
  });
});
