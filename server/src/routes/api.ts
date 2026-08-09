import { randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { compare, hash } from "bcryptjs";
import { z } from "zod";
import { env } from "../config/env";
import { authenticate, requireMissionAccess, requireRole } from "../middleware/auth";
import { appendEvent, demoStore } from "../store/demo-store";
import { authorizationExpiresAt, authorizationRequestSchema } from "../services/payload-safety";
import { validatedAiAdapter } from "../services/ai-adapter";
import { validateRoute } from "../services/geofence";
import type { Server } from "socket.io";
import { repositories } from "../repositories";
import { RESCUE_OBJECT_CLASSES } from "../../../src/shared/rescue-classes";
import {
  demoAuthenticationAllowed,
  issueAccessToken,
  revokeAccessToken,
} from "../services/auth-session";
import {
  assertAuthorizationValid,
  assertTransition,
  calculatePayloadWeight,
  payloadCatalog,
  SupplyWorkflowError,
  type SupplyMissionState,
} from "../services/supply-workflow";
import { consumeChallenge, issueChallenge } from "../services/auth-challenge";

export const apiRouter = Router();

apiRouter.post("/auth/demo", (_req, res) => {
  if (!demoAuthenticationAllowed(env.DATA_MODE))
    return res.status(403).json({
      error: {
        code: "DEMO_AUTHENTICATION_DISABLED",
        message: "Demo authentication is disabled in live mode",
      },
    });
  const user = demoStore.users[0]!;
  void issueAccessToken(user).then((token) => {
    const { passwordHash: _passwordHash, ...safeUser } = user;
    demoStore.auditEvents.unshift({
      id: randomUUID(),
      userId: user.id,
      role: user.role,
      action: "LOGIN",
      result: "SUCCESS",
      occurredAt: new Date().toISOString(),
      demo: true,
    });
    res.json({ data: { token, user: safeUser, mode: "demo" } });
  });
});
apiRouter.post("/auth/login", async (req, res) => {
  const credentials = z
    .object({ email: z.string().email(), password: z.string().min(12).max(128) })
    .parse(req.body);
  const user =
    env.DATA_MODE === "live"
      ? await repositories.auth.findUserByEmail(credentials.email.toLowerCase())
      : demoStore.users.find((candidate) => candidate.email === credentials.email.toLowerCase());
  if (
    !user ||
    user.status !== "ACTIVE" ||
    !(await compare(credentials.password, user.passwordHash))
  ) {
    if (env.DATA_MODE === "live")
      await repositories.auth.audit({ action: "LOGIN", result: "DENIED" });
    return res.status(401).json({
      error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password." },
    });
  }
  const token = await issueAccessToken(user);
  const { passwordHash: _passwordHash, ...safeUser } = user;
  if (env.DATA_MODE === "live")
    await repositories.auth.audit({
      userId: user.id,
      role: user.role,
      action: "LOGIN",
      result: "SUCCESS",
    });
  else
    demoStore.auditEvents.unshift({
      id: randomUUID(),
      userId: user.id,
      role: user.role,
      action: "LOGIN",
      result: "SUCCESS",
      occurredAt: new Date().toISOString(),
      demo: true,
    });
  res.json({ data: { token, user: safeUser, mode: env.DATA_MODE } });
});
const strongPassword = z
  .string()
  .min(12)
  .max(128)
  .regex(/[a-z]/, "Password requires a lowercase letter")
  .regex(/[A-Z]/, "Password requires an uppercase letter")
  .regex(/[0-9]/, "Password requires a number")
  .regex(/[^A-Za-z0-9]/, "Password requires a symbol");

apiRouter.post("/auth/register", async (req, res) => {
  if (env.DATA_MODE !== "live")
    return res.status(409).json({
      error: { code: "LIVE_ONLY", message: "Real registration is available in LIVE mode" },
    });
  const input = z
    .object({
      name: z.string().trim().min(2).max(120),
      email: z
        .string()
        .email()
        .transform((value) => value.toLowerCase()),
      password: strongPassword,
      requestedRole: z.enum(["observer", "operator", "commander"]),
    })
    .parse(req.body);
  if (await repositories.auth.findUserByEmail(input.email))
    return res.status(409).json({
      error: { code: "ACCOUNT_EXISTS", message: "An account already exists for this email" },
    });
  const user = await repositories.auth.createUser({
    id: randomUUID(),
    email: input.email,
    displayName: input.name,
    passwordHash: await hash(input.password, 12),
    role: input.requestedRole,
  });
  if (!user) throw new Error("USER_CREATE_FAILED");
  const delivery = await issueChallenge(user, "EMAIL_VERIFICATION");
  await repositories.auth.audit({
    userId: user.id,
    role: user.role,
    action: "USER_REGISTERED",
    result: delivery.delivered ? "SUCCESS" : "FAILED",
    metadata: { requestedRole: input.requestedRole },
  });
  (req.app.get("io") as Server | undefined)?.to("admin").emit("admin:user", {
    type: "USER_REGISTERED",
    userId: user.id,
  });
  res.status(201).json({
    data: {
      userId: user.id,
      email: user.email,
      status: "PENDING_VERIFICATION",
      emailSent: delivery.delivered,
    },
    ...(!delivery.delivered
      ? {
          error: {
            code: "EMAIL_NOT_CONFIGURED",
            message: "Account created, but email delivery is not configured",
          },
        }
      : {}),
  });
});

apiRouter.post("/auth/register/resend", async (req, res) => {
  const { email } = z.object({ email: z.string().email() }).parse(req.body);
  if (env.DATA_MODE === "live") {
    const user = await repositories.auth.findUserByEmail(email.toLowerCase());
    if (user?.status === "PENDING_VERIFICATION") await issueChallenge(user, "EMAIL_VERIFICATION");
  }
  res.status(202).json({ data: { message: "If verification is pending, a new code was sent." } });
});

apiRouter.post("/auth/register/verify", async (req, res) => {
  const input = z
    .object({ email: z.string().email(), code: z.string().regex(/^\d{6}$/) })
    .parse(req.body);
  if (env.DATA_MODE !== "live")
    return res.status(409).json({
      error: { code: "LIVE_ONLY", message: "Registration verification uses live accounts" },
    });
  const user = await repositories.auth.findUserByEmail(input.email.toLowerCase());
  if (!user || !(await consumeChallenge(user.id, "EMAIL_VERIFICATION", input.code)))
    return res
      .status(400)
      .json({ error: { code: "INVALID_CODE", message: "Code is invalid or expired" } });
  await repositories.auth.markEmailVerified(user.id);
  await repositories.auth.audit({
    userId: user.id,
    role: user.role,
    action: "EMAIL_VERIFIED",
    result: "SUCCESS",
  });
  (req.app.get("io") as Server | undefined)?.to("admin").emit("admin:user", {
    type: "EMAIL_VERIFIED",
    userId: user.id,
  });
  res.json({
    data: {
      status: "PENDING_APPROVAL",
      message: "Email verified. An administrator must approve access.",
    },
  });
});

apiRouter.post("/auth/password/forgot", async (req, res) => {
  const { email } = z.object({ email: z.string().email() }).parse(req.body);
  if (env.DATA_MODE === "live") {
    const user = await repositories.auth.findUserByEmail(email.toLowerCase());
    if (user?.status === "ACTIVE") {
      const delivery = await issueChallenge(user, "PASSWORD_RESET");
      await repositories.auth.audit({
        userId: user.id,
        role: user.role,
        action: "PASSWORD_RESET_REQUESTED",
        result: delivery.delivered ? "SUCCESS" : "FAILED",
      });
    }
  }
  res
    .status(202)
    .json({ data: { message: "If the account exists, reset instructions were sent." } });
});

apiRouter.post("/auth/password/reset", async (req, res) => {
  const input = z
    .object({
      email: z.string().email(),
      code: z.string().regex(/^\d{6}$/),
      password: strongPassword,
    })
    .parse(req.body);
  if (env.DATA_MODE !== "live")
    return res
      .status(409)
      .json({ error: { code: "LIVE_ONLY", message: "Password recovery uses live accounts" } });
  const user = await repositories.auth.findUserByEmail(input.email.toLowerCase());
  if (!user || !(await consumeChallenge(user.id, "PASSWORD_RESET", input.code)))
    return res
      .status(400)
      .json({ error: { code: "INVALID_CODE", message: "Code is invalid or expired" } });
  await repositories.auth.updatePassword(user.id, await hash(input.password, 12));
  await repositories.auth.audit({
    userId: user.id,
    role: user.role,
    action: "PASSWORD_RESET",
    result: "SUCCESS",
  });
  res.status(204).end();
});
apiRouter.use(authenticate);
apiRouter.post("/auth/email/request", async (req, res) => {
  if (env.DATA_MODE !== "live")
    return res
      .status(409)
      .json({ error: { code: "LIVE_ONLY", message: "Email verification uses live accounts" } });
  const user = await repositories.auth.findUserById(req.actor!.id);
  if (!user)
    return res.status(404).json({ error: { code: "USER_NOT_FOUND", message: "User not found" } });
  const delivery = await issueChallenge(user, "EMAIL_VERIFICATION");
  res.status(delivery.delivered ? 202 : 503).json({
    data: { delivered: delivery.delivered },
    ...(!delivery.delivered
      ? { error: { code: "EMAIL_NOT_CONFIGURED", message: "Email delivery is not configured" } }
      : {}),
  });
});
apiRouter.post("/auth/email/verify", async (req, res) => {
  const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
  if (!(await consumeChallenge(req.actor!.id, "EMAIL_VERIFICATION", code)))
    return res
      .status(400)
      .json({ error: { code: "INVALID_CODE", message: "Code is invalid or expired" } });
  await repositories.auth.markEmailVerified(req.actor!.id);
  res.status(204).end();
});
apiRouter.post("/auth/logout", async (req, res) => {
  await revokeAccessToken(req.actor!);
  if (env.DATA_MODE === "live")
    await repositories.auth.audit({
      userId: req.actor!.id,
      role: req.actor!.role,
      action: "LOGOUT",
      result: "SUCCESS",
    });
  else
    demoStore.auditEvents.unshift({
      id: randomUUID(),
      userId: req.actor!.id,
      role: req.actor!.role,
      action: "LOGOUT",
      result: "SUCCESS",
      occurredAt: new Date().toISOString(),
      demo: true,
    });
  res.status(204).end();
});
apiRouter.get("/me", (req, res) => res.json({ data: { actor: req.actor, mode: env.DATA_MODE } }));
apiRouter.get("/drones", async (_req, res) =>
  res.json({
    data: env.DATA_MODE === "live" ? await repositories.missions.listDrones() : demoStore.drones,
  }),
);
apiRouter.get("/missions", async (req, res) =>
  res.json({
    data:
      env.DATA_MODE === "live"
        ? await repositories.missions.listAccessible(req.actor!.id, req.actor!.role)
        : demoStore.missions,
  }),
);
apiRouter.use("/missions/:id", requireMissionAccess("id"));
apiRouter.get("/missions/:id", async (req, res) => {
  if (env.DATA_MODE === "live") {
    const mission = await repositories.missions.get(String(req.params.id));
    if (!mission)
      return res
        .status(404)
        .json({ error: { code: "MISSION_NOT_FOUND", message: "Mission not found" } });
    const waypoints = await repositories.missions.listWaypoints(String(req.params.id));
    return res.json({ data: { ...mission, waypoints } });
  }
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
  if (env.DATA_MODE === "live")
    return res.status(503).json({
      error: {
        code: "LIVE_OPERATION_UNAVAILABLE",
        message: "Live mission creation is unavailable until its database workflow is configured",
      },
    });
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
apiRouter.get("/missions/:id/waypoints", async (req, res) =>
  res.json({
    data:
      env.DATA_MODE === "live"
        ? await repositories.missions.listWaypoints(String(req.params.id))
        : demoStore.waypoints.filter((w) => w.missionId === req.params.id),
  }),
);
apiRouter.put(
  "/missions/:id/waypoints",
  requireRole("operator", "commander", "admin"),
  (req, res) => {
    if (env.DATA_MODE === "live")
      return res.status(503).json({
        error: {
          code: "LIVE_OPERATION_UNAVAILABLE",
          message: "Live route updates are unavailable until their database workflow is configured",
        },
      });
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
apiRouter.get("/missions/:id/alerts", async (req, res) =>
  res.json({
    data:
      env.DATA_MODE === "live"
        ? await repositories.rescueWorkflow.listAlerts(String(req.params.id))
        : demoStore.alerts.filter((a) => a.missionId === req.params.id),
  }),
);
apiRouter.patch(
  "/alerts/:id/acknowledge",
  requireRole("operator", "commander", "admin"),
  (req, res) => {
    if (env.DATA_MODE === "live")
      return res.status(503).json({
        error: {
          code: "LIVE_OPERATION_UNAVAILABLE",
          message: "Live alert acknowledgement is unavailable until persistence is configured",
        },
      });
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
apiRouter.get("/missions/:id/detections", async (req, res) =>
  res.json({
    data:
      env.DATA_MODE === "live"
        ? await repositories.rescueWorkflow.listDetections(String(req.params.id))
        : demoStore.detections.filter((d) => d.missionId === req.params.id),
  }),
);

const rescueLocationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyMeters: z.number().nonnegative().nullable(),
  timestamp: z.string().datetime(),
  source: z.enum(["device_gps", "operator_selected", "simulated"]),
  operatorConfirmed: z.boolean(),
});

export const rescueDetectionSchema = z.object({
  missionId: z.string().min(1),
  location: rescueLocationSchema,
  detection: z
    .object({
      detectionId: z.string().min(1),
      trackId: z.string().min(1),
      objectType: z.enum(RESCUE_OBJECT_CLASSES),
      classId: z.number().int().nonnegative(),
      className: z.enum(RESCUE_OBJECT_CLASSES),
      confidence: z.number().min(0).max(1),
      needsReview: z.boolean(),
      bbox: z.object({
        x: z.number().nonnegative(),
        y: z.number().nonnegative(),
        width: z.number().positive(),
        height: z.number().positive(),
      }),
      timestamp: z.string().datetime(),
      frameId: z.string().min(1),
      source: z.enum(["webcam", "image", "video"]),
      activity: z.enum(["movement_detected", "stationary", "no_track_available"]),
      status: z.literal("awaiting_verification"),
    })
    .refine((detection) => detection.objectType === detection.className, {
      message: "Model class name and object type must match",
    }),
});

apiRouter.post(
  "/rescue-detections",
  requireRole("operator", "commander", "admin"),
  async (req, res) => {
    const input = rescueDetectionSchema.parse(req.body);
    if (env.DATA_MODE === "live" && input.location.source === "simulated")
      return res.status(409).json({
        error: {
          code: "LIVE_LOCATION_REQUIRED",
          message: "Live mode requires a confirmed camera-device or drone GNSS location",
        },
      });
    const stored = {
      id: input.detection.detectionId,
      missionId: input.missionId,
      class: input.detection.objectType,
      classId: input.detection.classId,
      className: input.detection.className,
      confidence: input.detection.confidence,
      needsReview: input.detection.needsReview,
      activity: input.detection.activity,
      source: input.detection.source,
      bbox: input.detection.bbox,
      status: input.detection.status,
      simulatedLocation: input.location.source === "simulated",
      locationSource: input.location.source,
      accuracyMeters: input.location.accuracyMeters,
      locationTimestamp: input.location.timestamp,
      operatorConfirmed: input.location.operatorConfirmed,
      lat: input.location.lat,
      lng: input.location.lng,
      timestamp: input.detection.timestamp,
      trackId: input.detection.trackId,
    };
    const existing = demoStore.detections.find((item) => item.id === stored.id);
    if (existing) {
      const priorStatus = existing.status;
      Object.assign(existing, stored);
      if (priorStatus !== "awaiting_verification") existing.status = priorStatus;
    } else demoStore.detections.unshift(stored);
    appendEvent(input.missionId, "RESCUE_DETECTION_AWAITING_VERIFICATION", stored, req.actor!.id);
    if (env.DATA_MODE === "live") {
      await repositories.rescueWorkflow.saveDetection(stored);
      await repositories.missions.appendEvent(
        input.missionId,
        "RESCUE_DETECTION_AWAITING_VERIFICATION",
        stored,
        req.actor!.id,
      );
    }
    (req.app.get("io") as Server | undefined)
      ?.to(`mission:${input.missionId}`)
      .emit("rescue:detection", stored);
    res.status(existing ? 200 : 201).json({ data: stored });
  },
);

apiRouter.post(
  "/rescue-detections/:id/verify",
  requireRole("operator", "commander", "admin"),
  async (req, res) => {
    const { decision, location } = z
      .object({
        decision: z.enum(["confirmed_person", "needs_inspection", "false_detection"]),
        location: rescueLocationSchema.optional(),
      })
      .parse(req.body);
    const detection =
      env.DATA_MODE === "live"
        ? await repositories.rescueWorkflow.getDetection(String(req.params.id))
        : demoStore.detections.find((item) => item.id === req.params.id);
    if (!detection)
      return res.status(404).json({
        error: { code: "DETECTION_NOT_FOUND", message: "Detection not found" },
      });
    const decidedAt = new Date().toISOString();
    Object.assign(detection, {
      status: decision,
      decidedBy: req.actor!.id,
      decidedAt,
      ...(location
        ? {
            lat: location.lat,
            lng: location.lng,
            simulatedLocation: location.source === "simulated",
            locationSource: location.source,
            accuracyMeters: location.accuracyMeters,
            locationTimestamp: location.timestamp,
            operatorConfirmed: location.operatorConfirmed,
          }
        : {}),
    });
    if (env.DATA_MODE === "live") {
      if (location) await repositories.rescueWorkflow.saveDetection(detection);
      await repositories.rescueWorkflow.saveDecision(
        String(detection.id),
        decision,
        req.actor!.id,
        decidedAt,
      );
    }
    const missionId = String(detection.missionId);
    appendEvent(
      missionId,
      "RESCUE_DETECTION_OPERATOR_DECISION",
      { detectionId: detection.id, decision },
      req.actor!.id,
    );
    if (env.DATA_MODE === "live")
      await repositories.missions.appendEvent(
        missionId,
        "RESCUE_DETECTION_OPERATOR_DECISION",
        { detectionId: detection.id, decision },
        req.actor!.id,
      );
    if (env.DATA_MODE === "live")
      await repositories.auth.audit({
        userId: req.actor!.id,
        role: req.actor!.role,
        action: decision === "confirmed_person" ? "DETECTION_CONFIRMED" : "DETECTION_REJECTED",
        missionId,
        targetId: String(detection.id),
        result: "SUCCESS",
      });
    let alert: Record<string, unknown> | undefined;
    if (decision === "confirmed_person" && detection.class === "person") {
      alert = {
        id: randomUUID(),
        missionId,
        severity: "CRITICAL",
        category: "Detection",
        title: "RESCUE ALERT - OPERATOR VERIFIED",
        message: "Person detected and operator verified. Rescue action required.",
        latitude: detection.lat,
        longitude: detection.lng,
        simulatedLocation: Boolean(detection.simulatedLocation),
        locationSource: detection.locationSource,
        accuracyMeters: detection.accuracyMeters,
        locationTimestamp: detection.locationTimestamp,
        operatorConfirmed: detection.operatorConfirmed,
        verificationStatus: "VERIFIED - RESCUE ACTION REQUIRED",
        status: "ACTIVE",
        createdAt: new Date().toISOString(),
        confidence: detection.confidence,
        activity: detection.activity,
      };
      demoStore.alerts.unshift(alert);
      if (env.DATA_MODE === "live") await repositories.rescueWorkflow.saveAlert(alert);
      appendEvent(missionId, "RESCUE_ALERT_CREATED", alert, req.actor!.id);
      if (env.DATA_MODE === "live")
        await repositories.missions.appendEvent(
          missionId,
          "RESCUE_ALERT_CREATED",
          alert,
          req.actor!.id,
        );
      if (env.DATA_MODE === "live")
        await repositories.auth.audit({
          userId: req.actor!.id,
          role: req.actor!.role,
          action: "ALERT_CREATED",
          missionId,
          targetId: String(detection.id),
          result: "SUCCESS",
        });
      (req.app.get("io") as Server | undefined)
        ?.to(`mission:${missionId}`)
        .emit("rescue:alert", alert);
    }
    res.json({ data: { detection, alert } });
  },
);

const rescueSupplyMissionSchema = z.object({
  missionId: z.string().min(1),
  detectionId: z.string().min(1),
  targetId: z.string().min(1),
  payloadId: z.string().min(1),
  payloadKind: z.enum(["food", "medicine", "rescue_kit"]),
  quantity: z.number().int().positive().max(100),
  confidence: z.number().min(0).max(100),
  location: rescueLocationSchema,
});

apiRouter.get("/missions/:id/rescue-targets", async (req, res) => {
  if (env.DATA_MODE === "live") {
    const targets = await repositories.rescueWorkflow.listTargets(String(req.params.id));
    return res.json({
      data: targets.map((target) => ({
        id: `RESCUE-${target.trackId?.replace(/\D/g, "") || "01"}`,
        ...target,
        simulatedLocation: Boolean(target.simulatedLocation),
        status: target.supplyStatus ?? "VERIFIED",
      })),
    });
  }
  const targets = demoStore.detections
    .filter((item) => item.missionId === req.params.id && item.status === "confirmed_person")
    .map((detection) => {
      const supply = demoStore.rescueSupplyMissions.find(
        (item) => item.detectionId === detection.id,
      );
      const trackId = String(detection.trackId);
      return {
        id: `RESCUE-${trackId.replace(/\D/g, "") || "01"}`,
        detectionId: detection.id,
        trackId,
        confidence: Number(detection.confidence) * 100,
        activity: detection.activity,
        lat: detection.lat,
        lng: detection.lng,
        accuracyMeters: detection.accuracyMeters ?? null,
        locationTimestamp: detection.locationTimestamp ?? detection.timestamp,
        locationSource:
          detection.locationSource ?? (detection.simulatedLocation ? "simulated" : "device_gps"),
        operatorConfirmed: Boolean(detection.operatorConfirmed),
        simulatedLocation: Boolean(detection.simulatedLocation),
        status: supply?.status ?? "VERIFIED",
        payloadKind: supply?.payloadKind,
        payloadId: supply?.payloadId,
        supplyMissionId: supply?.id,
        commandId: supply?.commandId,
      };
    });
  res.json({ data: targets });
});

apiRouter.post(
  "/rescue-supply-missions",
  requireRole("operator", "commander", "admin"),
  async (req, res) => {
    const input = rescueSupplyMissionSchema.parse(req.body);
    const payload = calculatePayloadWeight(
      input.payloadKind,
      input.quantity,
      env.DRONE_PAYLOAD_CAPACITY_KG,
    );
    const detection =
      env.DATA_MODE === "demo"
        ? demoStore.detections.find((item) => item.id === input.detectionId)
        : undefined;
    if (env.DATA_MODE === "demo" && (!detection || detection.status !== "confirmed_person"))
      return res.status(409).json({
        error: {
          code: "VERIFIED_PERSON_REQUIRED",
          message: "An operator-verified person detection is required",
        },
      });
    const authoritativeLocation = detection
      ? {
          lat: Number(detection.lat),
          lng: Number(detection.lng),
          source: String(detection.locationSource ?? "simulated"),
          accuracyMeters:
            detection.accuracyMeters == null ? null : Number(detection.accuracyMeters),
          timestamp: String(detection.locationTimestamp ?? detection.timestamp),
          operatorConfirmed: Boolean(detection.operatorConfirmed),
        }
      : input.location;
    if (
      env.DATA_MODE === "demo" &&
      authoritativeLocation.source !== "simulated" &&
      (!authoritativeLocation.operatorConfirmed ||
        (authoritativeLocation.source === "device_gps" &&
          (authoritativeLocation.accuracyMeters === null ||
            authoritativeLocation.accuracyMeters > 100)))
    )
      return res.status(409).json({
        error: {
          code: "LOCATION_VERIFICATION_REQUIRED",
          message: "Confirm a device location with an accuracy radius of 100 metres or better",
        },
      });
    const supplyMission = {
      id: randomUUID(),
      ...input,
      payloadId: payload.id,
      payloadName: payload.name,
      unitWeightKg: payload.unitWeightKg,
      totalWeightKg: payload.totalWeightKg,
      capacityKg: payload.capacityKg,
      lat: authoritativeLocation.lat,
      lng: authoritativeLocation.lng,
      simulatedLocation: authoritativeLocation.source === "simulated",
      locationSource: authoritativeLocation.source,
      accuracyMeters: authoritativeLocation.accuracyMeters,
      locationTimestamp: authoritativeLocation.timestamp,
      operatorConfirmed: authoritativeLocation.operatorConfirmed,
      status: "PENDING",
      createdBy: req.actor!.id,
      createdAt: new Date().toISOString(),
    };
    if (env.DATA_MODE === "demo") {
      const duplicate = demoStore.rescueSupplyMissions.find(
        (item) =>
          item.detectionId === input.detectionId &&
          ["PENDING", "AUTHORIZED", "DISPATCHED"].includes(String(item.status)),
      );
      if (duplicate)
        return res.status(409).json({
          error: {
            code: "DUPLICATE_ACTIVE_SUPPLY_MISSION",
            message: "An active supply mission already exists for this target",
          },
        });
      demoStore.rescueSupplyMissions.unshift(supplyMission);
      appendEvent(input.missionId, "SUPPLY_MISSION_CREATED", supplyMission, req.actor!.id);
    } else {
      try {
        await repositories.rescueWorkflow.createSupplyMission(supplyMission);
      } catch (error) {
        const code = error instanceof Error ? error.message : "SUPPLY_MISSION_CREATE_FAILED";
        return res
          .status(409)
          .json({ error: { code, message: code.replaceAll("_", " ").toLowerCase() } });
      }
      await repositories.auth.audit({
        userId: req.actor!.id,
        role: req.actor!.role,
        action: "SUPPLY_MISSION_CREATED",
        missionId: input.missionId,
        targetId: input.targetId,
        result: "SUCCESS",
      });
    }
    (req.app.get("io") as Server | undefined)
      ?.to(`mission:${input.missionId}`)
      .emit("supply:mission", { type: "SUPPLY_MISSION_CREATED", data: supplyMission });
    res.status(201).json({ data: supplyMission });
  },
);

async function transitionSupplyMission(req: Request, res: Response, to: SupplyMissionState) {
  const actorId = req.actor!.id;
  const id = String(req.params.id);
  const options = z
    .object({ commandId: z.string().optional(), failureReason: z.string().max(500).optional() })
    .parse(req.body ?? {});
  let result: Record<string, unknown>;
  try {
    if (env.DATA_MODE === "live") {
      result = await repositories.rescueWorkflow.transitionSupplyMission(id, to, actorId, {
        ...(options.commandId ? { commandId: options.commandId } : {}),
        ...(options.failureReason ? { failureReason: options.failureReason } : {}),
        authorizationTtlSeconds: env.SUPPLY_AUTHORIZATION_TTL_SECONDS,
      });
    } else {
      const mission = demoStore.rescueSupplyMissions.find((item) => item.id === id);
      if (!mission)
        return res.status(404).json({
          error: { code: "SUPPLY_MISSION_NOT_FOUND", message: "Supply mission not found" },
        });
      assertTransition(mission.status as SupplyMissionState, to);
      const now = new Date();
      if ((to === "DISPATCHED" || to === "DELIVERED") && mission.authorizationExpiresAt)
        assertAuthorizationValid(String(mission.authorizationExpiresAt), now);
      Object.assign(mission, { status: to });
      if (to === "AUTHORIZED")
        Object.assign(mission, {
          authorizedBy: actorId,
          authorizedAt: now.toISOString(),
          authorizationExpiresAt: new Date(
            now.getTime() + env.SUPPLY_AUTHORIZATION_TTL_SECONDS * 1000,
          ).toISOString(),
        });
      if (to === "DISPATCHED")
        Object.assign(mission, {
          dispatchedAt: now.toISOString(),
          commandId: options.commandId ?? randomUUID(),
        });
      if (to === "DELIVERED") {
        Object.assign(mission, { deliveredAt: now.toISOString() });
        demoStore.deliveryEvidence.push({
          id: randomUUID(),
          ...mission,
          finalStatus: "DELIVERED",
          simulation: true,
        });
      }
      if (to === "FAILED")
        Object.assign(mission, {
          failureReason: options.failureReason ?? "Simulated delivery failed",
        });
      appendEvent(String(mission.missionId), `SUPPLY_MISSION_${to}`, mission, actorId);
      result = mission;
    }
  } catch (error) {
    const code =
      error instanceof SupplyWorkflowError
        ? error.code
        : error instanceof Error
          ? error.message
          : "SUPPLY_TRANSITION_FAILED";
    const message = error instanceof Error ? error.message : "Supply mission transition failed";
    return res
      .status(code === "SUPPLY_MISSION_NOT_FOUND" ? 404 : 409)
      .json({ error: { code, message } });
  }
  const missionId = String(result.missionId);
  if (env.DATA_MODE === "live")
    await repositories.auth.audit({
      userId: actorId,
      role: req.actor!.role,
      action: `MISSION_${to}`,
      missionId,
      targetId: String(result.targetId ?? ""),
      result: "SUCCESS",
    });
  (req.app.get("io") as Server | undefined)
    ?.to(`mission:${missionId}`)
    .emit("supply:mission", { type: `SUPPLY_MISSION_${to}`, data: result });
  return res.json({ data: result });
}

apiRouter.post(
  "/rescue-supply-missions/:id/authorize",
  requireRole("commander", "admin"),
  (req, res) => transitionSupplyMission(req, res, "AUTHORIZED"),
);
apiRouter.post(
  "/rescue-supply-missions/:id/dispatch",
  requireRole("commander", "admin"),
  (req, res) => transitionSupplyMission(req, res, "DISPATCHED"),
);
apiRouter.post(
  "/rescue-supply-missions/:id/complete",
  requireRole("commander", "admin"),
  async (req, res) => {
    return transitionSupplyMission(req, res, "DELIVERED");
  },
);
apiRouter.post("/rescue-supply-missions/:id/fail", requireRole("commander", "admin"), (req, res) =>
  transitionSupplyMission(req, res, "FAILED"),
);
apiRouter.post(
  "/rescue-supply-missions/:id/cancel",
  requireRole("commander", "admin"),
  (req, res) => transitionSupplyMission(req, res, "CANCELLED"),
);
apiRouter.post(
  "/integrations/ai/detections",
  requireRole("operator", "commander", "admin"),
  (req, res) => {
    if (env.DATA_MODE === "live")
      return res.status(503).json({
        error: {
          code: "LIVE_OPERATION_UNAVAILABLE",
          message:
            "This AI adapter is unavailable until a persistent live ingestion source is configured",
        },
      });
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
    if (env.DATA_MODE === "live")
      return res.status(503).json({
        error: {
          code: "LIVE_OPERATION_UNAVAILABLE",
          message:
            "Legacy payload authorization is disabled in live mode; use rescue supply missions",
        },
      });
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
apiRouter.get("/missions/:id/events", async (req, res) => {
  const data =
    env.DATA_MODE === "live"
      ? await repositories.missions.listEvents(String(req.params.id))
      : demoStore.events.filter((e) => e.missionId === req.params.id);
  res.json({ data });
});
apiRouter.get("/missions/:id/analytics", async (req, res) => {
  const data =
    env.DATA_MODE === "live"
      ? await repositories.missions.analytics(String(req.params.id))
      : {
          missionId: req.params.id,
          eventCount: demoStore.events.length,
          detectionCount: demoStore.detections.length,
          alertCount: demoStore.alerts.length,
        };
  res.json({ data: { ...data, successRate: 96 } });
});
apiRouter.get("/missions/:id/report.csv", async (req, res) => {
  const events =
    env.DATA_MODE === "live"
      ? await repositories.missions.listEvents(String(req.params.id))
      : demoStore.events.filter((event) => event.missionId === req.params.id);
  const escape = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const rows = [
    "event_id,event_type,occurred_at,actor_id",
    ...events.map((event) =>
      [event.id, event.type, event.occurredAt, event.actorId].map(escape).join(","),
    ),
  ];
  res.type("text/csv").attachment(`${req.params.id}-report.csv`).send(rows.join("\n"));
});
apiRouter.get("/admin/users", requireRole("admin"), async (_req, res) => {
  const users =
    env.DATA_MODE === "live"
      ? await repositories.auth.listUsers()
      : demoStore.users.map(({ passwordHash: _passwordHash, ...user }) => user);
  res.json({ data: users });
});
apiRouter.get("/admin/audit-events", requireRole("admin"), async (_req, res) => {
  if (env.DATA_MODE !== "live") return res.json({ data: demoStore.auditEvents.slice(0, 200) });
  res.json({ data: await repositories.auth.listAuditEvents(200) });
});
apiRouter.patch("/admin/users/:id", requireRole("admin"), async (req, res) => {
  const input = z
    .object({
      role: z.enum(["observer", "operator", "commander", "admin"]),
      status: z.enum(["PENDING_VERIFICATION", "PENDING_APPROVAL", "ACTIVE", "DISABLED", "LOCKED"]),
      missionId: z.string().min(1).optional(),
    })
    .parse(req.body);
  if (env.DATA_MODE === "live") {
    const target = await repositories.auth.findUserById(String(req.params.id));
    if (!target)
      return res.status(404).json({ error: { code: "USER_NOT_FOUND", message: "User not found" } });
    if (input.status === "ACTIVE" && target.status === "PENDING_VERIFICATION")
      return res.status(409).json({
        error: {
          code: "EMAIL_VERIFICATION_REQUIRED",
          message: "Email verification is required before approval",
        },
      });
    await repositories.auth.updateUser(String(req.params.id), input.role, input.status);
    if (input.status === "ACTIVE" && input.missionId)
      await repositories.missions.addMember(input.missionId, String(req.params.id));
  } else {
    const user = demoStore.users.find((item) => item.id === req.params.id);
    if (!user)
      return res.status(404).json({ error: { code: "USER_NOT_FOUND", message: "User not found" } });
    Object.assign(user, input);
  }
  if (env.DATA_MODE === "live")
    await repositories.auth.audit({
      userId: req.actor!.id,
      role: req.actor!.role,
      action: "USER_ACCESS_CHANGED",
      result: "SUCCESS",
      metadata: { targetUserId: req.params.id, ...input },
    });
  (req.app.get("io") as Server | undefined)?.to("admin").emit("admin:user", {
    type: "USER_ACCESS_CHANGED",
    userId: req.params.id,
  });
  res.json({ data: { id: req.params.id, ...input } });
});
apiRouter.put("/admin/settings/:key", requireRole("admin"), async (req, res) => {
  const value = z.unknown().parse(req.body);
  if (env.DATA_MODE === "live") {
    await repositories.auth.updateSetting(String(req.params.key), value, req.actor!.id);
    await repositories.auth.audit({
      userId: req.actor!.id,
      role: req.actor!.role,
      action: "SETTINGS_CHANGED",
      result: "SUCCESS",
      metadata: { key: req.params.key },
    });
  }
  res.json({ data: { key: req.params.key, value } });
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
  demoStore.rescueSupplyMissions.length = 0;
  demoStore.deliveryEvidence.length = 0;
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
    if (env.DATA_MODE === "live")
      return res.status(503).json({
        error: {
          code: "LIVE_OPERATION_UNAVAILABLE",
          message:
            "Legacy payload authorization is disabled in live mode; use rescue supply missions",
        },
      });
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
    if (env.DATA_MODE === "live")
      return res.status(503).json({
        error: {
          code: "LIVE_OPERATION_UNAVAILABLE",
          message: "Live drone command transport has not been configured",
        },
      });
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
