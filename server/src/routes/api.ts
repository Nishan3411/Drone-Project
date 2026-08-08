import { randomUUID } from "node:crypto";
import { Router } from "express";
import jwt from "jsonwebtoken";
import { compare } from "bcryptjs";
import { z } from "zod";
import { env } from "../config/env";
import { authenticate, requireRole } from "../middleware/auth";
import { appendEvent, demoStore } from "../store/demo-store";
import { authorizationExpiresAt, authorizationRequestSchema } from "../services/payload-safety";
import { validatedAiAdapter } from "../services/ai-adapter";
import { validateRoute } from "../services/geofence";

export const apiRouter = Router();

apiRouter.post("/auth/demo", (_req, res) => {
  const user = demoStore.users[0]!;
  const token = jwt.sign({ id: user.id, role: user.role }, env.JWT_SECRET, { expiresIn: "8h" });
  res.json({ data: { token, user } });
});
apiRouter.post("/auth/login", async (req, res) => {
  const credentials = z
    .object({ email: z.string().email(), password: z.string().min(8) })
    .parse(req.body);
  const user = demoStore.users.find((candidate) => candidate.email === credentials.email);
  if (!user || !(await compare(credentials.password, user.passwordHash))) {
    return res.status(401).json({
      error: { code: "INVALID_CREDENTIALS", message: "Email or password is incorrect" },
    });
  }
  const token = jwt.sign({ id: user.id, role: user.role }, env.JWT_SECRET, { expiresIn: "8h" });
  const { passwordHash: _passwordHash, ...safeUser } = user;
  res.json({ data: { token, user: safeUser } });
});
apiRouter.use(authenticate);
apiRouter.get("/me", (req, res) => res.json({ data: { actor: req.actor } }));
apiRouter.get("/drones", (_req, res) => res.json({ data: demoStore.drones }));
apiRouter.get("/missions", (_req, res) => res.json({ data: demoStore.missions }));
apiRouter.get("/missions/:id", (req, res) => {
  const mission = demoStore.missions.find((item) => item.id === req.params.id);
  if (!mission)
    return res
      .status(404)
      .json({ error: { code: "MISSION_NOT_FOUND", message: "Mission not found" } });
  res.json({
    data: { ...mission, waypoints: demoStore.waypoints.filter((w) => w.missionId === mission.id) },
  });
});
apiRouter.post("/missions", requireRole("commander", "admin"), (req, res) => {
  const input = z
    .object({
      name: z.string().min(3),
      type: z.string(),
      operationArea: z.string(),
      droneId: z.string().optional(),
    })
    .parse(req.body);
  const mission = {
    id: `AG-${new Date().getUTCFullYear()}-${String(demoStore.missions.length + 43).padStart(3, "0")}`,
    commanderId: req.actor!.id,
    status: "PLANNED",
    progress: 0,
    startedAt: new Date().toISOString(),
    ...input,
    droneId: input.droneId ?? "AEGIS-D01",
  };
  demoStore.missions.push(mission);
  appendEvent(mission.id, "MISSION_CREATED", input, req.actor!.id);
  res.status(201).json({ data: mission });
});
apiRouter.get("/missions/:id/waypoints", (req, res) =>
  res.json({ data: demoStore.waypoints.filter((w) => w.missionId === req.params.id) }),
);
apiRouter.put(
  "/missions/:id/waypoints",
  requireRole("operator", "commander", "admin"),
  (req, res) => {
    const points = z
      .array(
        z.object({
          id: z.string(),
          sequence: z.number().int().nonnegative(),
          name: z.string(),
          kind: z.string(),
          lat: z.number(),
          lng: z.number(),
          altitude: z.number().nonnegative(),
          status: z.string(),
        }),
      )
      .parse(req.body);
    demoStore.waypoints = demoStore.waypoints.filter((w) => w.missionId !== req.params.id);
    demoStore.waypoints.push(
      ...(points.map((p) => ({ ...p, missionId: req.params.id })) as typeof demoStore.waypoints),
    );
    appendEvent(String(req.params.id), "ROUTE_UPDATED", { count: points.length }, req.actor!.id);
    res.json({ data: points });
  },
);
apiRouter.get("/missions/:id/alerts", (req, res) =>
  res.json({ data: demoStore.alerts.filter((a) => a.missionId === req.params.id) }),
);
apiRouter.patch(
  "/alerts/:id/acknowledge",
  requireRole("operator", "commander", "admin"),
  (req, res) => {
    const alert = demoStore.alerts.find((a) => a.id === req.params.id);
    if (!alert)
      return res
        .status(404)
        .json({ error: { code: "ALERT_NOT_FOUND", message: "Alert not found" } });
    Object.assign(alert, {
      status: "ACKNOWLEDGED",
      acknowledgedBy: req.actor!.id,
      acknowledgedAt: new Date().toISOString(),
    });
    res.json({ data: alert });
  },
);
apiRouter.get("/missions/:id/detections", (req, res) =>
  res.json({ data: demoStore.detections.filter((d) => d.missionId === req.params.id) }),
);
apiRouter.post(
  "/integrations/ai/detections",
  requireRole("operator", "commander", "admin"),
  (req, res) => {
    const detection = validatedAiAdapter.ingest(req.body);
    const existing = demoStore.detections.find((item) => item.id === detection.id);
    if (existing) Object.assign(existing, detection);
    else demoStore.detections.unshift(detection);
    appendEvent(detection.missionId, "AI_DETECTION", {
      detectionId: detection.id,
      confidence: detection.confidence,
    });
    res.status(existing ? 200 : 201).json({ data: detection });
  },
);
apiRouter.post(
  "/integrations/telemetry",
  requireRole("operator", "commander", "admin"),
  (req, res) => {
    const sample = z
      .object({
        missionId: z.string(),
        droneId: z.string(),
        recordedAt: z.string().datetime(),
        battery: z.number().min(0).max(100),
        altitude: z.number(),
        speed: z.number(),
        lat: z.number(),
        lng: z.number(),
      })
      .parse(req.body);
    appendEvent(sample.missionId, "TELEMETRY_SAMPLE_ACCEPTED", {
      droneId: sample.droneId,
      recordedAt: sample.recordedAt,
    });
    res.status(202).json({ data: { accepted: true } });
  },
);
apiRouter.post("/navigation/validate", (req, res) => {
  const input = z
    .object({
      points: z.array(z.object({ lat: z.number(), lng: z.number() })),
      allowedPolygon: z.array(z.object({ lat: z.number(), lng: z.number() })).min(3),
      deniedPolygons: z
        .array(z.array(z.object({ lat: z.number(), lng: z.number() })).min(3))
        .default([]),
    })
    .parse(req.body);
  const results = validateRoute(input.points, input.allowedPolygon, input.deniedPolygons);
  res.json({ data: { valid: results.every((result) => result.allowed), results } });
});
apiRouter.get("/missions/:id/events", (req, res) =>
  res.json({ data: demoStore.events.filter((e) => e.missionId === req.params.id) }),
);
apiRouter.get("/missions/:id/analytics", (req, res) =>
  res.json({
    data: {
      missionId: req.params.id,
      eventCount: demoStore.events.length,
      detectionCount: demoStore.detections.length,
      alertCount: demoStore.alerts.length,
      successRate: 96,
    },
  }),
);
apiRouter.get("/missions/:id/report.csv", (req, res) => {
  const events = demoStore.events.filter((event) => event.missionId === req.params.id);
  const escape = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const rows = [
    "event_id,event_type,occurred_at,actor_id",
    ...events.map((event) =>
      [event.id, event.type, event.occurredAt, event.actorId].map(escape).join(","),
    ),
  ];
  res.type("text/csv").attachment(`${req.params.id}-report.csv`).send(rows.join("\n"));
});
apiRouter.post("/demo/reset", requireRole("commander", "admin"), (_req, res) => {
  if (env.DATA_MODE !== "demo")
    return res
      .status(409)
      .json({ error: { code: "DEMO_ONLY", message: "Demo controls are disabled in live mode" } });
  demoStore.alerts.length = 0;
  demoStore.detections.length = 0;
  demoStore.commands.length = 0;
  demoStore.events.length = 0;
  demoStore.authorizations.length = 0;
  Object.assign(demoStore.missions[0]!, {
    status: "ACTIVE",
    progress: 0.42,
    startedAt: new Date().toISOString(),
  });
  res.json({ data: { reset: true } });
});

apiRouter.post(
  "/payload-authorizations",
  requireRole("operator", "commander", "admin"),
  (req, res) => {
    const evidence = authorizationRequestSchema.parse(req.body);
    const authorization = {
      id: randomUUID(),
      ...evidence,
      requestedBy: req.actor!.id,
      decision: "PENDING",
      expiresAt: authorizationExpiresAt(),
      createdAt: new Date().toISOString(),
    };
    demoStore.authorizations.push(authorization);
    appendEvent(
      evidence.missionId,
      "PAYLOAD_AUTHORIZATION_REQUESTED",
      { authorizationId: authorization.id },
      req.actor!.id,
    );
    res.status(201).json({ data: authorization });
  },
);
apiRouter.post(
  "/payload-authorizations/:id/approve",
  requireRole("commander", "admin"),
  (req, res) => {
    const authorization = demoStore.authorizations.find((a) => a.id === req.params.id);
    if (!authorization)
      return res
        .status(404)
        .json({ error: { code: "AUTHORIZATION_NOT_FOUND", message: "Authorization not found" } });
    if (Date.parse(String(authorization.expiresAt)) < Date.now())
      return res
        .status(409)
        .json({ error: { code: "AUTHORIZATION_EXPIRED", message: "Authorization expired" } });
    Object.assign(authorization, {
      decision: "AUTHORIZED",
      decidedBy: req.actor!.id,
      decidedAt: new Date().toISOString(),
    });
    res.json({ data: authorization });
  },
);
apiRouter.post(
  "/missions/:id/commands",
  requireRole("operator", "commander", "admin"),
  (req, res) => {
    const input = z
      .object({
        type: z.enum([
          "START",
          "PAUSE",
          "RTH",
          "MANUAL_OVERRIDE",
          "ABORT",
          "EMERGENCY_STOP",
          "PAYLOAD_RELEASE",
        ]),
        idempotencyKey: z.string().min(8),
        authorizationId: z.string().optional(),
      })
      .parse(req.body);
    const prior = demoStore.commands.find(
      (command) => command.idempotencyKey === input.idempotencyKey,
    );
    if (prior) return res.json({ data: prior });
    if (input.type === "PAYLOAD_RELEASE") {
      const auth = demoStore.authorizations.find(
        (a) => a.id === input.authorizationId && a.decision === "AUTHORIZED",
      );
      if (!auth)
        return res.status(409).json({
          error: {
            code: "AUTHORIZATION_REQUIRED",
            message: "A current server authorization is required",
          },
        });
    }
    const command = {
      id: randomUUID(),
      missionId: req.params.id,
      actorId: req.actor!.id,
      ...input,
      status: "ACCEPTED",
      createdAt: new Date().toISOString(),
    };
    demoStore.commands.push(command);
    appendEvent(String(req.params.id), "COMMAND_ACCEPTED", command, req.actor!.id);
    res.status(202).json({ data: command });
  },
);
