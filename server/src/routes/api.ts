import { randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { compare, hash } from "bcryptjs";
import { z } from "zod";
import { env } from "../config/env";
import { authenticate, requireMissionAccess, requireRole } from "../middleware/auth";
import { appendEvent, demoStore, resetDemoStore } from "../store/demo-store";
import { enqueueDelivery, fleetSnapshot, resetFleet } from "../services/delivery-fleet";
import { authorizationExpiresAt, authorizationRequestSchema } from "../services/payload-safety";
import { validatedAiAdapter } from "../services/ai-adapter";
import { validateRoute } from "../services/geofence";
import type { Server } from "socket.io";
import { repositories } from "../repositories";
import { RESCUE_OBJECT_CLASSES } from "../../../src/shared/rescue-classes";
import { rescueIdFor } from "../../../src/shared/rescue-id";
import {
  demoAuthenticationAllowed,
  issueAccessToken,
  revokeAccessToken,
} from "../services/auth-session";
import {
  assertAuthorizationJustified,
  assertAuthorizationValid,
  assertTransition,
  calculatePayloadWeight,
  hasJustification,
  MIN_JUSTIFICATION_LENGTH,
  payloadCatalog,
  SupplyWorkflowError,
  type SupplyMissionState,
} from "../services/supply-workflow";
import { consumeChallenge, issueChallenge, verifyEmailChallenge } from "../services/auth-challenge";
import {
  assertAlertTransition,
  normalizeLegacyAlertStatus,
  type AlertStatus,
} from "../services/alert-workflow";
import {
  assertMissionTransition,
  missionIsEditable,
  type MissionWorkflowStatus,
} from "../services/mission-workflow";
import { validateMissionRoute } from "../services/mission-route";
import { dispatchToDrone, droneRuntime, sendDroneCommand } from "../services/drone-runtime";
import { authenticateDevice } from "../services/device-auth";
import { validateTelemetry } from "../services/telemetry-validation";

const missionWaypointSchema = z.object({
  name: z.string().min(1).max(120),
  action: z.enum(["NAVIGATE", "HOVER", "TARGET", "RETURN_HOME"]),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  altitude: z.number().finite().positive().max(120),
});

export const apiRouter = Router();

type AccountRole = (typeof demoStore.users)[number]["role"];

/** An account by id, wherever accounts are stored. */
async function findAccount(id: string) {
  return env.MYSQL_ACCOUNTS
    ? await repositories.auth.findUserById(id)
    : demoStore.users.find((user) => user.id === id);
}

async function auditAccount(record: {
  userId?: string;
  role?: AccountRole;
  action: string;
  result: "SUCCESS" | "DENIED" | "FAILED";
  metadata?: unknown;
}) {
  if (env.MYSQL_ACCOUNTS) await repositories.auth.audit(record);
  else if (record.userId && record.role)
    demoStore.auditEvents.unshift({
      id: randomUUID(),
      ...record,
      userId: record.userId,
      role: record.role,
      occurredAt: new Date().toISOString(),
      demo: true,
    });
}

/** What the sign-in page can offer on this server. */
apiRouter.get("/auth/options", (_req, res) => {
  res.json({ data: { signUp: env.MYSQL_ACCOUNTS, demo: env.DATA_MODE === "demo" } });
});
apiRouter.post("/auth/demo", async (req, res) => {
  if (!demoAuthenticationAllowed(env.DATA_MODE))
    return res.status(403).json({
      error: {
        code: "DEMO_AUTHENTICATION_DISABLED",
        message: "Demo authentication is disabled in live mode",
      },
    });
  // Demo mode only: optionally sign in as a specific demo role (defaults to the first demo user).
  const { role } = z
    .object({ role: z.enum(["operator", "commander"]).optional() })
    .parse(req.body ?? {});
  const demoUser =
    (role && demoStore.users.find((candidate) => candidate.role === role)) || demoStore.users[0]!;
  const user = await findAccount(demoUser.id);
  if (!user || user.status !== "ACTIVE")
    return res.status(403).json({
      error: {
        code: "DEMO_ACCOUNT_UNAVAILABLE",
        message: "The demo account is missing or suspended. Sign in with another account.",
      },
    });
  const token = await issueAccessToken(user);
  const { passwordHash: _passwordHash, ...safeUser } = user;
  await auditAccount({ userId: user.id, role: user.role, action: "LOGIN", result: "SUCCESS" });
  res.json({ data: { token, user: safeUser, mode: "demo" } });
});

const emailAddress = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.string().email("Enter a valid email address.").max(255));

/** Why a person with the right password still cannot come in. */
const SIGN_IN_BLOCKED = {
  PENDING_EMAIL_VERIFICATION: {
    code: "EMAIL_NOT_VERIFIED",
    message: "Confirm your email address first. Open the link we sent you.",
  },
  EMAIL_VERIFIED: {
    code: "AWAITING_APPROVAL",
    message: "Your email is confirmed. An administrator still has to approve your account.",
  },
  SUSPENDED: {
    code: "ACCOUNT_SUSPENDED",
    message: "This account is suspended. Contact an administrator.",
  },
  DISABLED: {
    code: "ACCOUNT_SUSPENDED",
    message: "This account is disabled. Contact an administrator.",
  },
  LOCKED: {
    code: "ACCOUNT_SUSPENDED",
    message: "This account is locked. Contact an administrator.",
  },
} as const;
// Checked when no account matches, so response time does not reveal which emails exist.
const unknownAccountHash = hash(randomUUID(), 12);

apiRouter.post("/auth/login", async (req, res) => {
  const credentials = z
    .object({ email: emailAddress, password: z.string().min(1).max(128) })
    .parse(req.body);
  const user = env.MYSQL_ACCOUNTS
    ? await repositories.auth.findUserByEmail(credentials.email)
    : demoStore.users.find((candidate) => candidate.email === credentials.email);
  const passwordMatches = await compare(
    credentials.password,
    user?.passwordHash ?? (await unknownAccountHash),
  );
  if (!user || !passwordMatches) {
    await auditAccount({ action: "LOGIN", result: "DENIED" });
    return res.status(401).json({
      error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password." },
    });
  }
  // Said only to someone who knows the password, so it reveals nothing to a stranger.
  if (user.status !== "ACTIVE") {
    await auditAccount({
      userId: user.id,
      role: user.role,
      action: "LOGIN",
      result: "DENIED",
      metadata: { status: user.status },
    });
    return res.status(403).json({ error: SIGN_IN_BLOCKED[user.status] });
  }
  const token = await issueAccessToken(user);
  const { passwordHash: _passwordHash, ...safeUser } = user;
  await auditAccount({ userId: user.id, role: user.role, action: "LOGIN", result: "SUCCESS" });
  res.json({ data: { token, user: safeUser, mode: env.CONFIGURED_DATA_MODE } });
});
const strongPassword = z
  .string()
  .min(12, "Use at least 12 characters")
  .max(128)
  .regex(/[a-z]/, "Password requires a lowercase letter")
  .regex(/[A-Z]/, "Password requires an uppercase letter")
  .regex(/[0-9]/, "Password requires a number")
  .regex(/[^A-Za-z0-9]/, "Password requires a symbol");

const accountsNeedDatabase = {
  error: {
    code: "ACCOUNTS_NEED_DATABASE",
    message: "This server runs with demo accounts only. Set ACCOUNT_STORE=mysql to use real ones.",
  },
};
const accountExists = {
  error: {
    code: "ACCOUNT_EXISTS",
    message: "An account with this email already exists. Sign in instead.",
  },
};
const isDuplicateEntry = (error: unknown) =>
  (error as { code?: string } | null)?.code === "ER_DUP_ENTRY";

/** Links and codes may only be shown on the developer's own computer. */
const isOwnComputer = (req: Request) =>
  ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "");

/** Sends a sign-up link. A failed email never fails the request: the person can ask again. */
async function sendVerification(
  req: Request,
  user: { id: string; email: string; displayName: string; role: AccountRole },
  action: string,
) {
  try {
    const delivery = await issueChallenge(user, "EMAIL_VERIFICATION");
    await auditAccount({ userId: user.id, role: user.role, action, result: "SUCCESS" });
    return {
      emailSent: true,
      ...(delivery.previewUrl && isOwnComputer(req) ? { previewUrl: delivery.previewUrl } : {}),
    };
  } catch (error) {
    console.error("Verification email failed", error);
    await auditAccount({ userId: user.id, role: user.role, action, result: "FAILED" });
    return { emailSent: false };
  }
}

/** Sign-up: confirm the email address, then an administrator approves the account and its role. */
apiRouter.post("/auth/register", async (req, res) => {
  if (!env.MYSQL_ACCOUNTS) return res.status(409).json(accountsNeedDatabase);
  const input = z
    .object({
      name: z.string().trim().min(2, "Enter your full name.").max(120),
      email: emailAddress,
      password: strongPassword,
      requestedRole: z.enum(["operator", "commander"]),
    })
    .parse(req.body);
  if (await repositories.auth.findUserByEmail(input.email))
    return res.status(409).json(accountExists);
  let user;
  try {
    user = await repositories.auth.createUser({
      id: randomUUID(),
      email: input.email,
      displayName: input.name,
      passwordHash: await hash(input.password, 12),
      requestedRole: input.requestedRole,
    });
  } catch (error) {
    // Two sign-ups at the same moment: the database lets only one through.
    if (isDuplicateEntry(error)) return res.status(409).json(accountExists);
    throw error;
  }
  const delivery = await sendVerification(req, user, "USER_REGISTERED");
  (req.app.get("io") as Server | undefined)?.to("admin").emit("USER_CREATED", {
    userId: user.id,
    status: user.status,
  });
  return res.status(201).json({ data: { email: user.email, ...delivery } });
});

apiRouter.post("/auth/register/resend", async (req, res) => {
  if (!env.MYSQL_ACCOUNTS) return res.status(409).json(accountsNeedDatabase);
  const { email } = z.object({ email: emailAddress }).parse(req.body);
  const user = await repositories.auth.findUserByEmail(email);
  const delivery =
    user?.status === "PENDING_EMAIL_VERIFICATION"
      ? await sendVerification(req, user, "VERIFICATION_EMAIL_RESENT")
      : undefined;
  // The same answer whether or not the account exists; the preview is for local development.
  res.status(202).json({
    data: {
      message: "If this email is waiting to be confirmed, a new link is on its way.",
      ...(delivery?.previewUrl ? { previewUrl: delivery.previewUrl } : {}),
    },
  });
});

apiRouter.post("/auth/email/verify-link", async (req, res) => {
  if (!env.MYSQL_ACCOUNTS) return res.status(409).json(accountsNeedDatabase);
  const input = z
    .object({
      userId: z.string().uuid(),
      token: z.string().min(32).max(256),
    })
    .parse(req.body);
  const user = await repositories.auth.findUserById(input.userId);
  if (user?.emailVerifiedAt)
    return res
      .status(409)
      .json({ error: { code: "ALREADY_VERIFIED", message: "Email is already verified." } });
  const verification = user ? await verifyEmailChallenge(user.id, input.token) : "INVALID";
  if (verification !== "VERIFIED") {
    if (user)
      await repositories.auth.audit({
        userId: user.id,
        role: user.role,
        action:
          verification === "EXPIRED" ? "VERIFICATION_LINK_EXPIRED" : "EMAIL_VERIFICATION_FAILED",
        result: "DENIED",
      });
    return res.status(verification === "LOCKED" ? 429 : 400).json({
      error: {
        code:
          verification === "EXPIRED"
            ? "LINK_EXPIRED"
            : verification === "LOCKED"
              ? "LINK_LOCKED"
              : "INVALID_LINK",
        message:
          verification === "EXPIRED"
            ? "This verification link has expired. Request a new link."
            : verification === "LOCKED"
              ? "This verification link is locked. Request a new link."
              : "This verification link is invalid or has already been used.",
      },
    });
  }
  await repositories.auth.audit({
    userId: user!.id,
    role: user!.role,
    action: "EMAIL_VERIFIED",
    result: "SUCCESS",
    metadata: { method: "EMAIL_LINK" },
  });
  const verifiedUser = await repositories.auth.findUserById(user!.id);
  (req.app.get("io") as Server | undefined)?.to("admin").emit("USER_EMAIL_VERIFIED", {
    userId: user!.id,
    email: user!.email,
    name: user!.displayName,
    status: "EMAIL_VERIFIED",
    emailVerifiedAt: verifiedUser?.emailVerifiedAt?.toISOString(),
  });
  res.json({
    data: {
      status: "EMAIL_VERIFIED",
      message: "Your email is confirmed. An administrator will approve your account next.",
    },
  });
});

apiRouter.post("/auth/password/forgot", async (req, res) => {
  if (!env.MYSQL_ACCOUNTS) return res.status(409).json(accountsNeedDatabase);
  const { email } = z.object({ email: emailAddress }).parse(req.body);
  const user = await repositories.auth.findUserByEmail(email);
  let previewCode: string | undefined;
  if (user?.status === "ACTIVE") {
    // Any failure is recorded but not reported, or the answer would reveal that the account exists.
    try {
      const delivery = await issueChallenge(user, "PASSWORD_RESET");
      if (isOwnComputer(req)) previewCode = delivery.previewCode;
      await auditAccount({
        userId: user.id,
        role: user.role,
        action: "PASSWORD_RESET_REQUESTED",
        result: "SUCCESS",
      });
    } catch (error) {
      console.error("Password reset email failed", error);
      await auditAccount({
        userId: user.id,
        role: user.role,
        action: "PASSWORD_RESET_REQUESTED",
        result: "FAILED",
      });
    }
  }
  res.status(202).json({
    data: {
      message: "If the account exists, a reset code was sent.",
      ...(previewCode ? { previewCode } : {}),
    },
  });
});

apiRouter.post("/auth/password/reset", async (req, res) => {
  if (!env.MYSQL_ACCOUNTS) return res.status(409).json(accountsNeedDatabase);
  const input = z
    .object({
      email: emailAddress,
      code: z.string().regex(/^\d{6}$/, "Enter the six-digit code."),
      password: strongPassword,
    })
    .parse(req.body);
  const user = await repositories.auth.findUserByEmail(input.email);
  if (
    user?.status !== "ACTIVE" ||
    (await consumeChallenge(user.id, "PASSWORD_RESET", input.code)) !== "VERIFIED"
  )
    return res.status(400).json({
      error: { code: "INVALID_CODE", message: "This code is wrong or has expired." },
    });
  await repositories.auth.updatePassword(user.id, await hash(input.password, 12));
  await auditAccount({
    userId: user.id,
    role: user.role,
    action: "PASSWORD_RESET",
    result: "SUCCESS",
  });
  res.status(204).end();
});
apiRouter.post("/device/telemetry", async (req, res) => {
  if (env.DRONE_PROVIDER !== "simulator")
    return res.status(503).json({
      error: {
        code: "DEVICE_INGESTION_UNAVAILABLE",
        message: "Simulator ingestion is not enabled",
      },
    });
  if (
    !authenticateDevice(
      { deviceId: req.header("x-device-id"), secret: req.header("x-device-secret") },
      { deviceId: env.SIMULATOR_DEVICE_ID, secret: env.SIMULATOR_DEVICE_SECRET },
    )
  )
    return res.status(401).json({
      error: { code: "DEVICE_AUTHENTICATION_FAILED", message: "Invalid device credential" },
    });
  const previous = await droneRuntime.telemetry();
  const sample = validateTelemetry(req.body, previous);
  const accepted = await repositories.drones.acceptTelemetry(
    sample,
    sample.sequence % env.TELEMETRY_PERSIST_EVERY === 0,
  );
  const io = req.app.get("io") as Server | undefined;
  io?.to(`mission:${sample.missionId}`).emit("DRONE_TELEMETRY", {
    ...sample,
    sequenceGap: accepted.gap,
    provider: "simulator",
  });
  return res.status(202).json({ data: { accepted: true, sequenceGap: accepted.gap } });
});

apiRouter.use(authenticate);
apiRouter.post("/auth/password/change", async (req, res) => {
  if (!env.MYSQL_ACCOUNTS) return res.status(409).json(accountsNeedDatabase);
  const input = z
    .object({ currentPassword: z.string().min(1).max(128), newPassword: strongPassword })
    .parse(req.body);
  const user = await repositories.auth.findUserById(req.actor!.id);
  if (!user || !(await compare(input.currentPassword, user.passwordHash)))
    return res
      .status(401)
      .json({ error: { code: "INVALID_CREDENTIALS", message: "Current password is incorrect" } });
  if (input.newPassword === input.currentPassword)
    return res.status(400).json({
      error: { code: "PASSWORD_UNCHANGED", message: "Choose a password you have not used here." },
    });
  await repositories.auth.updatePassword(user.id, await hash(input.newPassword, 12));
  await repositories.auth.audit({
    userId: user.id,
    role: user.role,
    action: "PASSWORD_CHANGED",
    result: "SUCCESS",
  });
  res.status(204).end();
});
apiRouter.post("/auth/logout", async (req, res) => {
  await revokeAccessToken(req.actor!);
  await auditAccount({
    userId: req.actor!.id,
    role: req.actor!.role,
    action: "LOGOUT",
    result: "SUCCESS",
  });
  res.status(204).end();
});
apiRouter.get("/me", (req, res) =>
  res.json({ data: { actor: req.actor, mode: env.CONFIGURED_DATA_MODE } }),
);
apiRouter.get("/drones", async (_req, res) =>
  res.json({
    data: env.DATA_MODE !== "demo" ? await repositories.drones.list() : demoStore.drones,
  }),
);
apiRouter.get("/drones/status", async (_req, res) =>
  res.json({
    data: {
      device: droneRuntime.device,
      provider: droneRuntime.provider.kind,
      status: await droneRuntime.status(),
      telemetry: await droneRuntime.telemetry(),
    },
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
apiRouter.post("/missions", requireRole("operator", "commander"), async (req, res) => {
  const input = z
    .object({
      name: z.string().min(3),
      type: z.string(),
      operationArea: z.string(),
      alertId: z.string().min(1),
      priority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("HIGH"),
      droneId: z.string().optional(),
    })
    .parse(req.body);
  if (env.DATA_MODE === "live") {
    const mission = await repositories.missions.createFromAlert({
      ...input,
      actorId: req.actor!.id,
      actorRole: req.actor!.role,
    });
    const io = req.app.get("io") as Server | undefined;
    io?.to("admin").emit("MISSION_CREATED", mission);
    return res.status(201).json({ data: mission });
  }
  const sourceAlert = demoStore.alerts.find((alert) => alert.id === input.alertId);
  if (!sourceAlert)
    throw Object.assign(new Error("Alert not found"), { status: 404, code: "ALERT_NOT_FOUND" });
  if (sourceAlert.status !== "IN_PROGRESS")
    throw Object.assign(new Error("Alert must be in progress before mission creation."), {
      status: 409,
      code: "ALERT_NOT_READY",
    });
  if (
    demoStore.missions.some(
      (candidate) =>
        (candidate as Record<string, unknown>).alertId === input.alertId &&
        !["COMPLETED", "FAILED", "CANCELLED"].includes(String(candidate.status)),
    )
  )
    throw Object.assign(new Error("An active mission already exists for this alert."), {
      status: 409,
      code: "DUPLICATE_ACTIVE_MISSION",
    });
  const mission = {
    id: `AG-${new Date().getUTCFullYear()}-${String(demoStore.missions.length + 43).padStart(3, "0")}`,
    commanderId: req.actor!.id,
    status: "DRAFT",
    progress: 0,
    createdAt: new Date().toISOString(),
    startedAt: new Date().toISOString(),
    ...input,
    droneId: input.droneId ?? "AEGIS-D01",
  };
  demoStore.missions.push(mission);
  appendEvent(mission.id, "MISSION_CREATED", input, req.actor!.id);
  const io = req.app.get("io") as Server | undefined;
  io?.to("admin").emit("MISSION_CREATED", mission);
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
apiRouter.put("/missions/:id/waypoints", requireRole("operator", "commander"), (req, res) => {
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
});
const missionEvent = (req: Request, event: string, data: unknown) => {
  const io = req.app.get("io") as Server | undefined;
  io?.to(`mission:${String(req.params.id)}`).emit(event, data);
  io?.to("admin").emit(event, data);
};
const requireDemoEditableMission = (id: string) => {
  const mission = demoStore.missions.find((candidate) => candidate.id === id);
  if (!mission)
    throw Object.assign(new Error("Mission not found"), { status: 404, code: "MISSION_NOT_FOUND" });
  if (!missionIsEditable(String(mission.status)))
    throw Object.assign(new Error("Mission route is locked"), {
      status: 409,
      code: "MISSION_LOCKED",
    });
  return mission;
};
apiRouter.post(
  "/missions/:id/waypoints",
  requireRole("operator", "commander"),
  async (req, res) => {
    const point = missionWaypointSchema.parse(req.body);
    let data;
    if (env.DATA_MODE === "live")
      data = await repositories.missions.addWaypoint(
        String(req.params.id),
        point,
        req.actor!.id,
        req.actor!.role,
      );
    else {
      requireDemoEditableMission(String(req.params.id));
      const current = demoStore.waypoints.filter((w) => w.missionId === req.params.id);
      const kind =
        point.action === "NAVIGATE"
          ? "WAYPOINT"
          : point.action === "RETURN_HOME"
            ? "RETURN"
            : point.action;
      demoStore.waypoints.push({
        id: randomUUID(),
        missionId: String(req.params.id),
        sequence: current.length + 1,
        name: point.name,
        kind,
        status: "PENDING",
        lat: point.lat,
        lng: point.lng,
        altitude: point.altitude,
      } as (typeof demoStore.waypoints)[number]);
      data = demoStore.waypoints.filter((w) => w.missionId === req.params.id);
      appendEvent(String(req.params.id), "WAYPOINT_ADDED", point, req.actor!.id);
    }
    missionEvent(req, "WAYPOINT_ADDED", data);
    res.status(201).json({ data });
  },
);
apiRouter.patch(
  "/missions/:id/waypoints/:waypointId",
  requireRole("operator", "commander"),
  async (req, res) => {
    const point = missionWaypointSchema.parse(req.body);
    let data;
    if (env.DATA_MODE === "live")
      data = await repositories.missions.updateWaypoint(
        String(req.params.id),
        String(req.params.waypointId),
        point,
        req.actor!.id,
        req.actor!.role,
      );
    else {
      requireDemoEditableMission(String(req.params.id));
      const waypoint = demoStore.waypoints.find(
        (w) => w.id === req.params.waypointId && w.missionId === req.params.id,
      );
      if (!waypoint)
        throw Object.assign(new Error("Waypoint not found"), {
          status: 404,
          code: "WAYPOINT_NOT_FOUND",
        });
      Object.assign(waypoint, {
        name: point.name,
        lat: point.lat,
        lng: point.lng,
        altitude: point.altitude,
      });
      data = demoStore.waypoints.filter((w) => w.missionId === req.params.id);
      appendEvent(String(req.params.id), "WAYPOINT_UPDATED", point, req.actor!.id);
    }
    missionEvent(req, "WAYPOINT_UPDATED", data);
    res.json({ data });
  },
);
apiRouter.delete(
  "/missions/:id/waypoints/:waypointId",
  requireRole("operator", "commander"),
  async (req, res) => {
    let data;
    if (env.DATA_MODE === "live")
      data = await repositories.missions.deleteWaypoint(
        String(req.params.id),
        String(req.params.waypointId),
        req.actor!.id,
        req.actor!.role,
      );
    else {
      requireDemoEditableMission(String(req.params.id));
      demoStore.waypoints = demoStore.waypoints.filter(
        (w) => !(w.id === req.params.waypointId && w.missionId === req.params.id),
      );
      data = demoStore.waypoints
        .filter((w) => w.missionId === req.params.id)
        .map((w, index) => Object.assign(w, { sequence: index + 1 }));
      appendEvent(String(req.params.id), "WAYPOINT_DELETED", {}, req.actor!.id);
    }
    missionEvent(req, "WAYPOINT_DELETED", data);
    res.json({ data });
  },
);
apiRouter.post(
  "/missions/:id/validate-route",
  requireRole("operator", "commander"),
  async (req, res) => {
    let data;
    if (env.DATA_MODE === "live")
      data = await repositories.missions.validateRoute(
        String(req.params.id),
        req.actor!.id,
        req.actor!.role,
      );
    else {
      const mission = requireDemoEditableMission(String(req.params.id));
      data = validateMissionRoute(
        demoStore.waypoints
          .filter((w) => w.missionId === req.params.id)
          .map((w) => ({ lat: w.lat, lng: w.lng, altitude: w.altitude })),
      );
      Object.assign(mission, {
        routeValidationStatus: data.valid ? "VALID" : "REJECTED",
        routeValidationDetail: data,
      });
      appendEvent(String(req.params.id), "ROUTE_UPDATED", data, req.actor!.id);
    }
    missionEvent(req, "ROUTE_UPDATED", data);
    res.status(data.valid ? 200 : 409).json({ data });
  },
);
apiRouter.post("/missions/:id/assign", requireRole("commander"), async (req, res) => {
  const { operatorId } = z.object({ operatorId: z.string().min(1) }).parse(req.body);
  let data;
  if (env.DATA_MODE === "live")
    data = await repositories.missions.assign(
      String(req.params.id),
      operatorId,
      req.actor!.id,
      req.actor!.role,
    );
  else {
    data = requireDemoEditableMission(String(req.params.id));
    const assignee = await findAccount(operatorId);
    if (assignee?.status !== "ACTIVE" || !["operator", "commander"].includes(assignee.role))
      throw Object.assign(new Error("Invalid mission assignee"), {
        status: 409,
        code: "INVALID_MISSION_ASSIGNEE",
      });
    Object.assign(data, { assignedTo: operatorId });
    appendEvent(String(req.params.id), "MISSION_ASSIGNED", { operatorId }, req.actor!.id);
  }
  missionEvent(req, "MISSION_ASSIGNED", data);
  res.json({ data });
});
const missionTransition = async (req: Request, to: MissionWorkflowStatus, note?: string) => {
  let data;
  if (env.DATA_MODE === "live")
    data = await repositories.missions.transition(
      String(req.params.id),
      to,
      req.actor!.id,
      req.actor!.role,
      note,
    );
  else {
    const mission = demoStore.missions.find((candidate) => candidate.id === req.params.id);
    if (!mission)
      throw Object.assign(new Error("Mission not found"), {
        status: 404,
        code: "MISSION_NOT_FOUND",
      });
    const from = String(mission.status) as MissionWorkflowStatus;
    assertMissionTransition(from, to);
    const record = mission as Record<string, unknown>;
    if (to === "PENDING" && record.routeValidationStatus !== "VALID")
      throw Object.assign(new Error("Route must pass server validation"), {
        status: 409,
        code: "ROUTE_NOT_VALIDATED",
      });
    if (to === "AUTHORIZED" && (!record.assignedTo || record.routeValidationStatus !== "VALID"))
      throw Object.assign(new Error("Mission not ready"), {
        status: 409,
        code: "MISSION_NOT_READY",
      });
    if (to === "DISPATCHED")
      throw Object.assign(new Error("No drone provider connected"), {
        status: 503,
        code: "DRONE_NOT_CONNECTED",
      });
    Object.assign(mission, { status: to });
    appendEvent(String(req.params.id), `MISSION_${to}`, { from, to, note }, req.actor!.id);
    data = mission;
  }
  missionEvent(req, `MISSION_${to}`, data);
  return data;
};
apiRouter.post("/missions/:id/submit", requireRole("operator", "commander"), async (req, res) =>
  res.json({ data: await missionTransition(req, "PENDING") }),
);
apiRouter.post("/missions/:id/authorize", requireRole("commander"), async (req, res) =>
  res.json({ data: await missionTransition(req, "AUTHORIZED") }),
);
apiRouter.post("/missions/:id/dispatch", requireRole("commander"), async (req, res) => {
  if (env.DRONE_PROVIDER === "simulator")
    return res.json({ data: await dispatchToDrone(String(req.params.id), req.actor!.id) });
  return res.json({ data: await missionTransition(req, "DISPATCHED") });
});
apiRouter.get("/missions/:id/drone-commands", async (req, res) =>
  res.json({
    data:
      env.DATA_MODE === "demo" ? [] : await repositories.drones.listCommands(String(req.params.id)),
  }),
);
apiRouter.get("/missions/:id/telemetry", async (req, res) =>
  res.json({
    data:
      env.DATA_MODE === "demo"
        ? []
        : await repositories.drones.listTelemetry(String(req.params.id)),
  }),
);
apiRouter.get("/missions/:id/delivery-evidence", async (req, res) =>
  res.json({
    data:
      env.DATA_MODE === "demo"
        ? demoStore.deliveryEvidence.filter((item) => item.missionId === req.params.id)
        : await repositories.rescueWorkflow.listDeliveryEvidence(String(req.params.id)),
  }),
);
apiRouter.post(
  "/missions/:id/drone-commands",
  requireRole("operator", "commander"),
  async (req, res) => {
    const { command } = z
      .object({
        command: z.enum([
          "TAKEOFF",
          "LAND",
          "HOVER",
          "GOTO",
          "START_MISSION",
          "PAUSE_MISSION",
          "RESUME_MISSION",
          "RETURN_HOME",
          "CANCEL_MISSION",
        ]),
      })
      .parse(req.body);
    res.status(202).json({
      data: await sendDroneCommand({
        missionId: String(req.params.id),
        actorId: req.actor!.id,
        command,
      }),
    });
  },
);
apiRouter.post("/missions/:id/start", requireRole("operator", "commander"), async (req, res) =>
  res.json({ data: await missionTransition(req, "IN_PROGRESS") }),
);
apiRouter.post("/missions/:id/complete", requireRole("operator", "commander"), async (req, res) =>
  res.json({ data: await missionTransition(req, "COMPLETED") }),
);
apiRouter.post("/missions/:id/fail", requireRole("operator", "commander"), async (req, res) => {
  const { reason } = z.object({ reason: z.string().min(10) }).parse(req.body);
  res.json({ data: await missionTransition(req, "FAILED", reason) });
});
apiRouter.post("/missions/:id/cancel", requireRole("commander"), async (req, res) => {
  const { reason } = z.object({ reason: z.string().min(10) }).parse(req.body);
  res.json({ data: await missionTransition(req, "CANCELLED", reason) });
});
apiRouter.get("/missions/:id/alerts", async (req, res) =>
  res.json({
    data:
      env.DATA_MODE === "live"
        ? await repositories.rescueWorkflow.listAlerts(String(req.params.id))
        : demoStore.alerts.filter((a) => a.missionId === req.params.id),
  }),
);
apiRouter.get("/alerts/:id", async (req, res) => {
  const alert =
    env.DATA_MODE === "live"
      ? await repositories.rescueWorkflow.getAlert(String(req.params.id))
      : demoStore.alerts.find((item) => item.id === req.params.id);
  if (!alert)
    return res.status(404).json({ error: { code: "ALERT_NOT_FOUND", message: "Alert not found" } });
  res.json({ data: alert });
});
apiRouter.get("/admin/alerts", requireRole("admin"), async (_req, res) => {
  const alerts =
    env.DATA_MODE === "live"
      ? await repositories.rescueWorkflow.listAllAlerts(100)
      : demoStore.alerts.slice(0, 100);
  res.json({ data: alerts });
});
apiRouter.get("/admin/detections", requireRole("admin"), async (_req, res) =>
  res.json({
    data:
      env.DATA_MODE === "live"
        ? await repositories.rescueWorkflow.listRecentDetections()
        : demoStore.detections.slice(0, 100),
  }),
);

const transitionAlert = async (
  req: Request,
  requestedStatus: AlertStatus,
  options: { assignedTo?: string; note?: string } = {},
) => {
  let alert: Record<string, unknown>;
  if (env.DATA_MODE === "live") {
    alert = await repositories.rescueWorkflow.transitionAlert({
      alertId: String(req.params.id),
      requestedStatus,
      actorId: req.actor!.id,
      actorRole: req.actor!.role as "operator" | "commander",
      ...options,
    });
  } else {
    const stored = demoStore.alerts.find((item) => item.id === req.params.id);
    if (!stored)
      throw Object.assign(new Error("Alert not found"), { status: 404, code: "ALERT_NOT_FOUND" });
    const previousStatus = normalizeLegacyAlertStatus(String(stored.status));
    assertAlertTransition(previousStatus, requestedStatus);
    if (requestedStatus === "ASSIGNED") {
      if (req.actor!.role !== "commander")
        throw Object.assign(new Error("Only a commander may assign alerts."), {
          status: 403,
          code: "FORBIDDEN",
        });
      const assignee = await findAccount(options.assignedTo ?? "");
      if (
        !assignee ||
        assignee.status !== "ACTIVE" ||
        !["operator", "commander"].includes(assignee.role)
      )
        throw Object.assign(new Error("Alert assignee must be an active operator or commander."), {
          status: 409,
          code: "INVALID_ALERT_ASSIGNEE",
        });
    }
    if (
      ["IN_PROGRESS", "RESOLVED"].includes(requestedStatus) &&
      req.actor!.role === "operator" &&
      stored.assignedTo !== req.actor!.id
    )
      throw Object.assign(new Error("Only the assigned operator may update this alert."), {
        status: 403,
        code: "ALERT_NOT_ASSIGNED_TO_ACTOR",
      });
    const now = new Date().toISOString();
    Object.assign(stored, { status: requestedStatus, updatedAt: now });
    if (requestedStatus === "ACKNOWLEDGED")
      Object.assign(stored, { acknowledgedBy: req.actor!.id, acknowledgedAt: now });
    if (requestedStatus === "ASSIGNED")
      Object.assign(stored, {
        assignedTo: options.assignedTo,
        assignedAt: now,
        assignedToName: (await findAccount(options.assignedTo ?? ""))?.displayName,
      });
    if (requestedStatus === "IN_PROGRESS")
      Object.assign(stored, { startedBy: req.actor!.id, startedAt: now });
    if (requestedStatus === "RESOLVED")
      Object.assign(stored, {
        resolvedBy: req.actor!.id,
        resolvedAt: now,
        resolutionNote: options.note,
      });
    if (requestedStatus === "ESCALATED")
      Object.assign(stored, {
        escalatedBy: req.actor!.id,
        escalatedAt: now,
        escalationReason: options.note,
      });
    if (requestedStatus === "CANCELLED")
      Object.assign(stored, {
        cancelledBy: req.actor!.id,
        cancelledAt: now,
        cancellationReason: options.note,
      });
    const action = requestedStatus === "IN_PROGRESS" ? "ALERT_STARTED" : `ALERT_${requestedStatus}`;
    appendEvent(
      String(stored.missionId),
      action,
      { alertId: stored.id, previousStatus, newStatus: requestedStatus, ...options },
      req.actor!.id,
    );
    demoStore.auditEvents.unshift({
      id: randomUUID(),
      userId: req.actor!.id,
      role: req.actor!.role,
      action,
      missionId: stored.missionId,
      targetId: stored.id,
      result: "SUCCESS",
      metadata: { previousStatus, newStatus: requestedStatus, ...options },
      occurredAt: now,
    });
    alert = stored;
  }
  const eventName =
    requestedStatus === "IN_PROGRESS" ? "ALERT_IN_PROGRESS" : `ALERT_${requestedStatus}`;
  const io = req.app.get("io") as Server | undefined;
  io?.to(`mission:${String(alert.missionId)}`).emit(eventName, {
    alertId: alert.id,
    missionId: alert.missionId,
    status: requestedStatus,
  });
  io?.to("admin").emit(eventName, {
    alertId: alert.id,
    missionId: alert.missionId,
    status: requestedStatus,
  });
  return alert;
};

apiRouter.post("/alerts/:id/acknowledge", requireRole("operator", "commander"), async (req, res) =>
  res.json({ data: await transitionAlert(req, "ACKNOWLEDGED") }),
);
// Keep the original PATCH route as a backwards-compatible transport alias.
apiRouter.patch("/alerts/:id/acknowledge", requireRole("operator", "commander"), async (req, res) =>
  res.json({ data: await transitionAlert(req, "ACKNOWLEDGED") }),
);
apiRouter.post("/alerts/:id/assign", requireRole("commander"), async (req, res) => {
  const { operatorId } = z.object({ operatorId: z.string().min(1).max(64) }).parse(req.body);
  res.json({ data: await transitionAlert(req, "ASSIGNED", { assignedTo: operatorId }) });
});
apiRouter.post("/alerts/:id/start", requireRole("operator", "commander"), async (req, res) =>
  res.json({ data: await transitionAlert(req, "IN_PROGRESS") }),
);
apiRouter.post("/alerts/:id/resolve", requireRole("operator", "commander"), async (req, res) => {
  const { resolutionNote } = z
    .object({ resolutionNote: z.string().trim().min(10).max(1000) })
    .parse(req.body);
  res.json({ data: await transitionAlert(req, "RESOLVED", { note: resolutionNote }) });
});
apiRouter.post("/alerts/:id/escalate", requireRole("commander"), async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().min(10).max(1000) }).parse(req.body);
  res.json({ data: await transitionAlert(req, "ESCALATED", { note: reason }) });
});
apiRouter.post("/alerts/:id/cancel", requireRole("commander"), async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().min(10).max(1000) }).parse(req.body);
  res.json({ data: await transitionAlert(req, "CANCELLED", { note: reason }) });
});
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

const rescueSnapshotSchema = z
  .string()
  .max(120_000)
  .regex(
    /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/,
    "Snapshot must be an image data URL",
  );

const rescueAssessmentSchema = z.object({
  situation: z.enum(["in_water", "lying_down", "stranded", "on_dry_ground"]),
  label: z.string().min(1).max(120),
  payloadKind: z.enum(["food", "medicine", "rescue_kit"]),
  priority: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  groupSize: z.number().int().min(1).max(50),
  waterFraction: z.number().min(0).max(1),
  reasons: z.array(z.string().max(200)).max(8),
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
      firstSeen: z.string().datetime().optional(),
      lastSeen: z.string().datetime().optional(),
      frameCount: z.number().int().positive().default(1),
      modelName: z.string().min(1).max(120).default("YOLOv10n"),
      modelVersion: z.string().min(1).max(160).default("legacy-client"),
    })
    .refine((detection) => detection.objectType === detection.className, {
      message: "Model class name and object type must match",
    }),
});

apiRouter.post("/rescue-detections", requireRole("operator", "commander"), async (req, res) => {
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
    firstSeen: input.detection.firstSeen ?? input.detection.timestamp,
    lastSeen: input.detection.lastSeen ?? input.detection.timestamp,
    frameCount: input.detection.frameCount,
    modelName: input.detection.modelName,
    modelVersion: input.detection.modelVersion,
    evidenceReference: input.detection.frameId,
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
  (req.app.get("io") as Server | undefined)
    ?.to(`mission:${input.missionId}`)
    .emit(existing ? "AI_DETECTION_UPDATED" : "AI_DETECTION_CREATED", stored);
  res.status(existing ? 200 : 201).json({ data: stored });
});

apiRouter.post(
  "/rescue-detections/:id/verify",
  requireRole("operator", "commander"),
  async (req, res) => {
    const { decision, location, reason, snapshot, assessment } = z
      .object({
        decision: z.enum(["confirmed_person", "needs_inspection", "false_detection"]),
        location: rescueLocationSchema.optional(),
        reason: z.string().max(500).optional(),
        // Small JPEG of the confirmed person cropped from the drone frame, for responders.
        snapshot: rescueSnapshotSchema.optional(),
        // What the AI suggested the person needs, worked out in the operator's browser.
        assessment: rescueAssessmentSchema.optional(),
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
    if (decision === "confirmed_person" && detection.class !== "person")
      return res.status(409).json({
        error: {
          code: "DETECTION_NOT_CONFIRMABLE",
          message: "Only a person detection can be confirmed as a person.",
        },
      });
    // Low-confidence people (murky flood video, partly submerged) can still be confirmed by an
    // operator who has looked, but only with a written reason that is kept in the audit log.
    if (
      decision === "confirmed_person" &&
      Boolean(detection.needsReview) &&
      !hasJustification(reason)
    )
      return res.status(409).json({
        error: {
          code: "LOW_CONFIDENCE_JUSTIFICATION_REQUIRED",
          message: `This detection is below the confidence threshold. Describe what you saw (at least ${MIN_JUSTIFICATION_LENGTH} characters) to confirm it.`,
        },
      });
    const decidedAt = new Date().toISOString();
    // Demo mode keeps the snapshot and needs assessment with the detection so every screen
    // (dashboard, rescue board, responder phone) can show them. Live persistence does not store
    // images yet, so there they stay in the operator's browser.
    if (env.DATA_MODE !== "live" && decision === "confirmed_person")
      Object.assign(detection, {
        ...(snapshot ? { snapshot } : {}),
        ...(assessment ? { assessment } : {}),
        rescueId:
          detection.rescueId ??
          rescueIdFor(
            String(detection.trackId),
            demoStore.detections
              .filter((item) => item.missionId === detection.missionId && item.rescueId)
              .map((item) => String(item.rescueId)),
          ),
      });
    Object.assign(detection, {
      status: decision,
      decidedBy: req.actor!.id,
      decidedAt,
      verifiedBy: req.actor!.id,
      verifiedAt: decidedAt,
      verificationReason: reason ?? null,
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
        reason,
      );
    }
    const missionId = String(detection.missionId);
    (req.app.get("io") as Server | undefined)
      ?.to(`mission:${missionId}`)
      .emit("AI_VERIFICATION_UPDATED", {
        detectionId: detection.id,
        decision,
        verifiedBy: req.actor!.id,
        verifiedAt: decidedAt,
        reason: reason ?? null,
      });
    appendEvent(
      missionId,
      "RESCUE_DETECTION_OPERATOR_DECISION",
      { detectionId: detection.id, decision, ...(reason ? { reason } : {}) },
      req.actor!.id,
    );
    if (env.DATA_MODE === "live")
      await repositories.missions.appendEvent(
        missionId,
        "RESCUE_DETECTION_OPERATOR_DECISION",
        { detectionId: detection.id, decision, ...(reason ? { reason } : {}) },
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
        detectionId: String(detection.id),
        targetId: String(detection.id),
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
        status: "CREATED",
        createdBy: req.actor!.id,
        createdByRole: req.actor!.role,
        createdAt: new Date().toISOString(),
        // Alerts report confidence as a percentage, like every other alert source.
        confidence: Math.round(Number(detection.confidence) * 1000) / 10,
        activity: detection.activity,
      };
      demoStore.alerts.unshift(alert);
      if (env.DATA_MODE === "live") await repositories.rescueWorkflow.saveAlert(alert);
      appendEvent(missionId, "RESCUE_ALERT_CREATED", alert, req.actor!.id);
      const io = req.app.get("io") as Server | undefined;
      io?.to(`mission:${missionId}`).emit("rescue:alert", alert);
      io?.to(`mission:${missionId}`).emit("ALERT_CREATED", {
        alertId: alert.id,
        missionId,
        status: "CREATED",
      });
      io?.to("admin").emit("ALERT_CREATED", { alertId: alert.id, missionId, status: "CREATED" });
    }
    res.json({ data: { detection, alert } });
  },
);

// A ground responder reports reaching a confirmed person. Recorded in the mission log and raised
// as an alert so the control room sees it on its own screens.
apiRouter.post(
  "/rescue-detections/:id/on-scene",
  requireRole("operator", "commander"),
  async (req, res) => {
    const { targetLabel, responderName } = z
      .object({
        targetLabel: z.string().min(1).max(64),
        responderName: z.string().min(1).max(80).optional(),
      })
      .parse(req.body ?? {});
    const detection =
      env.DATA_MODE === "live"
        ? await repositories.rescueWorkflow.getDetection(String(req.params.id))
        : demoStore.detections.find((item) => item.id === req.params.id);
    if (!detection)
      return res.status(404).json({
        error: { code: "DETECTION_NOT_FOUND", message: "Detection not found" },
      });
    const missionId = String(detection.missionId);
    const alert = {
      id: randomUUID(),
      missionId,
      severity: "INFO",
      category: "System",
      title: `RESPONDER ON SCENE - ${targetLabel}`,
      message: `${responderName ?? req.actor!.id} reports reaching the person.`,
      latitude: detection.lat,
      longitude: detection.lng,
      status: "CREATED",
      createdBy: req.actor!.id,
      createdByRole: req.actor!.role,
      createdAt: new Date().toISOString(),
    };
    demoStore.alerts.unshift(alert);
    if (env.DATA_MODE === "live") await repositories.rescueWorkflow.saveAlert(alert);
    appendEvent(
      missionId,
      "RESPONDER_ON_SCENE",
      { detectionId: String(detection.id), targetLabel },
      req.actor!.id,
    );
    const io = req.app.get("io") as Server | undefined;
    io?.to(`mission:${missionId}`).emit("ALERT_CREATED", {
      alertId: alert.id,
      missionId,
      status: "CREATED",
    });
    return res.status(201).json({ data: alert });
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
    // Numbered in the order they were located, so a number stays with its person.
    const ids = new Map<string, string>();
    const located = (target: (typeof targets)[number]) =>
      new Date(target.locationTimestamp ?? 0).getTime();
    for (const target of [...targets].sort(
      (a, b) => located(a) - located(b) || a.detectionId.localeCompare(b.detectionId),
    ))
      ids.set(target.detectionId, rescueIdFor(target.trackId ?? "", [...ids.values()]));
    return res.json({
      data: targets.map((target) => ({
        id: ids.get(target.detectionId),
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
        id: String(detection.rescueId ?? rescueIdFor(trackId, [])),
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
        // Same fields the live repository returns, so timers and "latest delivery" work in demo.
        payloadName: supply?.payloadName,
        quantity: supply?.quantity,
        unitWeightKg: supply?.unitWeightKg,
        totalWeightKg: supply?.totalWeightKg,
        capacityKg: supply?.capacityKg,
        authorizedAt: supply?.authorizedAt,
        authorizationExpiresAt: supply?.authorizationExpiresAt,
        dispatchedAt: supply?.dispatchedAt,
        deliveredAt: supply?.deliveredAt,
        failureReason: supply?.failureReason,
        photo: detection.snapshot,
        assessment: detection.assessment,
      };
    });
  res.json({ data: targets });
});

apiRouter.post(
  "/rescue-supply-missions",
  requireRole("operator", "commander"),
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
    .object({
      commandId: z.string().optional(),
      failureReason: z.string().max(500).optional(),
      justification: z.string().max(500).optional(),
    })
    .parse(req.body ?? {});
  let result: Record<string, unknown>;
  try {
    if (env.DATA_MODE === "live") {
      result = await repositories.rescueWorkflow.transitionSupplyMission(id, to, actorId, {
        ...(options.commandId ? { commandId: options.commandId } : {}),
        ...(options.failureReason ? { failureReason: options.failureReason } : {}),
        ...(options.justification ? { justification: options.justification } : {}),
        authorizationTtlSeconds: env.SUPPLY_AUTHORIZATION_TTL_SECONDS,
      });
    } else {
      const mission = demoStore.rescueSupplyMissions.find((item) => item.id === id);
      if (!mission)
        return res.status(404).json({
          error: { code: "SUPPLY_MISSION_NOT_FOUND", message: "Supply mission not found" },
        });
      const now = new Date();
      assertTransition(
        mission.status as SupplyMissionState,
        to,
        mission.authorizationExpiresAt as string | undefined,
        now,
      );
      // Approval gates the launch; once dispatched, the flight may outlast it.
      if (to === "DISPATCHED" && mission.authorizationExpiresAt)
        assertAuthorizationValid(String(mission.authorizationExpiresAt), now);
      if (to === "AUTHORIZED") {
        const detection = demoStore.detections.find((item) => item.id === mission.detectionId);
        const confidencePercent =
          mission.confidence != null
            ? Number(mission.confidence)
            : Number(detection?.confidence ?? 0) * 100;
        assertAuthorizationJustified(confidencePercent, options.justification);
      }
      Object.assign(mission, { status: to });
      if (to === "AUTHORIZED")
        Object.assign(mission, {
          ...(options.justification ? { authorizationJustification: options.justification } : {}),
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
      // The scout found the person; the courier drone now carries the kit to that location.
      if (to === "DISPATCHED") enqueueDelivery(id, req.app.get("io") as Server | undefined);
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

/** Scout + courier fleet. Only demo mode simulates the courier; live mode uses the drone runtime. */
apiRouter.get("/fleet", (_req, res) => {
  if (env.DATA_MODE !== "demo")
    return res.json({
      data: {
        available: false,
        reason: "The two-drone courier simulation runs in demo mode only.",
      },
    });
  res.json({ data: fleetSnapshot() });
});

apiRouter.post("/rescue-supply-missions/:id/authorize", requireRole("commander"), (req, res) =>
  transitionSupplyMission(req, res, "AUTHORIZED"),
);
apiRouter.post("/rescue-supply-missions/:id/dispatch", requireRole("commander"), (req, res) =>
  transitionSupplyMission(req, res, "DISPATCHED"),
);
apiRouter.post(
  "/rescue-supply-missions/:id/complete",
  requireRole("commander"),
  async (req, res) => {
    return transitionSupplyMission(req, res, "DELIVERED");
  },
);
apiRouter.post("/rescue-supply-missions/:id/fail", requireRole("commander"), (req, res) =>
  transitionSupplyMission(req, res, "FAILED"),
);
apiRouter.post("/rescue-supply-missions/:id/cancel", requireRole("commander"), (req, res) =>
  transitionSupplyMission(req, res, "CANCELLED"),
);
apiRouter.post("/integrations/ai/detections", requireRole("operator", "commander"), (req, res) => {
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
});
apiRouter.post("/integrations/telemetry", requireRole("operator", "commander"), (req, res) => {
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
});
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
  const users = env.MYSQL_ACCOUNTS
    ? await repositories.auth.listUsers()
    : demoStore.users.map(({ passwordHash: _passwordHash, ...user }) => user);
  res.json({ data: users });
});
apiRouter.post("/admin/users", requireRole("admin"), async (req, res) => {
  if (!env.MYSQL_ACCOUNTS) return res.status(409).json(accountsNeedDatabase);
  const input = z
    .object({
      name: z.string().trim().min(2).max(120),
      email: emailAddress,
      password: strongPassword,
    })
    .parse(req.body);
  if (await repositories.auth.findUserByEmail(input.email))
    return res.status(409).json(accountExists);
  const user = await repositories.auth.createUser({
    id: randomUUID(),
    email: input.email,
    displayName: input.name,
    passwordHash: await hash(input.password, 12),
    createdBy: req.actor!.id,
  });
  if (!user) throw new Error("USER_CREATE_FAILED");
  await repositories.auth.audit({
    userId: req.actor!.id,
    role: "admin",
    action: "USER_CREATED",
    result: "SUCCESS",
    metadata: { targetUserId: user.id },
  });
  const io = req.app.get("io") as Server | undefined;
  io?.to("admin").emit("USER_CREATED", {
    userId: user.id,
    email: user.email,
    name: user.displayName,
    status: user.status,
  });
  let delivery: Awaited<ReturnType<typeof issueChallenge>>;
  try {
    delivery = await issueChallenge(user, "EMAIL_VERIFICATION");
    await repositories.auth.audit({
      userId: req.actor!.id,
      role: "admin",
      action: "VERIFICATION_EMAIL_SENT",
      result: "SUCCESS",
      metadata: { targetUserId: user.id, provider: delivery.provider },
    });
  } catch (error) {
    await repositories.auth.audit({
      userId: req.actor!.id,
      role: "admin",
      action: "VERIFICATION_EMAIL_SEND_FAILED",
      result: "FAILED",
      metadata: {
        targetUserId: user.id,
        errorCode: (error as { code?: string }).code ?? "EMAIL_DELIVERY_FAILED",
      },
    });
    return res.status(202).json({
      data: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        role: "unassigned",
        status: "PENDING_EMAIL_VERIFICATION",
        emailSent: false,
      },
      error: {
        code: "EMAIL_SEND_FAILED",
        message:
          "User created, but the verification email could not be sent. Please retry sending the verification email.",
      },
    });
  }
  res.status(201).json({
    data: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: "unassigned",
      status: "PENDING_EMAIL_VERIFICATION",
      emailSent: true,
      ...(delivery.previewUrl ? { verificationPreviewUrl: delivery.previewUrl } : {}),
    },
  });
});
apiRouter.delete("/admin/users/:id", requireRole("admin"), async (req, res) => {
  z.object({ confirmation: z.literal("DELETE") }).parse(req.body);
  const userId = String(req.params.id);
  if (userId === req.actor!.id)
    return res.status(403).json({
      error: {
        code: "SELF_DELETE_NOT_ALLOWED",
        message: "Administrators cannot delete themselves",
      },
    });

  if (env.MYSQL_ACCOUNTS) {
    const deleted = await repositories.auth.deleteSuspendedUser(userId, req.actor!.id);
    (req.app.get("io") as Server | undefined)?.to("admin").emit("USER_DELETED", deleted);
    return res.json({ data: deleted });
  }

  const index = demoStore.users.findIndex((candidate) => candidate.id === userId);
  if (index < 0)
    return res
      .status(404)
      .json({ error: { code: "USER_NOT_FOUND", message: "User account was not found" } });
  const target = demoStore.users[index]!;
  if (target.status !== "SUSPENDED")
    return res.status(409).json({
      error: {
        code: "USER_MUST_BE_SUSPENDED",
        message: "Only suspended users can be permanently deleted",
      },
    });
  demoStore.users.splice(index, 1);
  const deleted = { userId, deletedAt: new Date().toISOString() };
  demoStore.auditEvents.unshift({
    id: randomUUID(),
    userId: req.actor!.id,
    role: "admin",
    action: "USER_DELETED",
    targetId: userId,
    result: "SUCCESS",
    metadata: {
      deletedUserId: userId,
      deletedUserRole: target.role,
      previousStatus: "SUSPENDED",
      deletedBy: req.actor!.id,
      deletedAt: deleted.deletedAt,
    },
    occurredAt: deleted.deletedAt,
  });
  (req.app.get("io") as Server | undefined)?.to("admin").emit("USER_DELETED", deleted);
  return res.json({ data: deleted });
});
apiRouter.post("/admin/users/:id/resend-verification", requireRole("admin"), async (req, res) => {
  if (!env.MYSQL_ACCOUNTS) return res.status(409).json(accountsNeedDatabase);
  const user = await repositories.auth.findUserById(String(req.params.id));
  if (!user)
    return res.status(404).json({ error: { code: "USER_NOT_FOUND", message: "User not found" } });
  if (user.emailVerifiedAt || user.status !== "PENDING_EMAIL_VERIFICATION")
    return res
      .status(409)
      .json({ error: { code: "ALREADY_VERIFIED", message: "Email is already verified." } });
  try {
    const delivery = await issueChallenge(user, "EMAIL_VERIFICATION");
    await repositories.auth.audit({
      userId: req.actor!.id,
      role: "admin",
      action: "VERIFICATION_EMAIL_RESENT",
      result: "SUCCESS",
      metadata: { targetUserId: user.id },
    });
    res.status(202).json({
      data: {
        message: "Verification email sent.",
        ...(delivery.previewUrl ? { verificationPreviewUrl: delivery.previewUrl } : {}),
      },
    });
  } catch (error) {
    await repositories.auth.audit({
      userId: req.actor!.id,
      role: "admin",
      action: "VERIFICATION_EMAIL_SEND_FAILED",
      result: "FAILED",
      metadata: {
        targetUserId: user.id,
        errorCode: (error as { code?: string }).code ?? "EMAIL_DELIVERY_FAILED",
      },
    });
    const deliveryError = error as { code?: string; message?: string };
    res.status(503).json({
      error: {
        code: deliveryError.code ?? "EMAIL_DELIVERY_FAILED",
        message:
          deliveryError.message ?? "The email provider could not deliver the verification message.",
      },
    });
  }
});
apiRouter.get("/admin/audit-events", requireRole("admin"), async (_req, res) => {
  // Demo mode keeps the rescue audit in memory even when the accounts are in MySQL.
  const scenario = env.DATA_MODE === "live" ? [] : demoStore.auditEvents;
  const stored = env.MYSQL_ACCOUNTS ? await repositories.auth.listAuditEvents(200) : [];
  const time = (event: Record<string, unknown>) =>
    new Date(event["occurredAt"] as string | Date).getTime();
  res.json({ data: [...scenario, ...stored].sort((a, b) => time(b) - time(a)).slice(0, 200) });
});
apiRouter.patch("/admin/users/:id", requireRole("admin"), async (req, res) => {
  const input = z
    .object({
      role: z.enum(["operator", "commander"]),
      status: z.enum(["ACTIVE", "SUSPENDED", "DISABLED"]),
      missionId: z.string().min(1).optional(),
    })
    .parse(req.body);
  if (req.params.id === req.actor!.id)
    return res.status(403).json({
      error: { code: "SELF_CHANGE_NOT_ALLOWED", message: "You cannot change your own access." },
    });
  if (env.MYSQL_ACCOUNTS) {
    const target = await repositories.auth.findUserById(String(req.params.id));
    if (!target)
      return res.status(404).json({ error: { code: "USER_NOT_FOUND", message: "User not found" } });
    if (input.status === "ACTIVE" && !target.emailVerifiedAt)
      return res.status(409).json({
        error: {
          code: "EMAIL_VERIFICATION_REQUIRED",
          message: "Email verification is required before approval",
        },
      });
    if (input.status === "ACTIVE") {
      if (!(await repositories.auth.activateWithRole(String(req.params.id), input.role)))
        return res.status(409).json({
          error: {
            code: "ACTIVATION_NOT_ALLOWED",
            message: "Only a confirmed or suspended account can be activated",
          },
        });
    } else await repositories.auth.updateUser(String(req.params.id), input.role, input.status);
    if (env.DATA_MODE === "live" && input.status === "ACTIVE" && input.missionId)
      await repositories.missions.addMember(input.missionId, String(req.params.id));
  } else {
    const user = demoStore.users.find((item) => item.id === req.params.id);
    if (!user)
      return res.status(404).json({ error: { code: "USER_NOT_FOUND", message: "User not found" } });
    Object.assign(user, input);
  }
  if (env.MYSQL_ACCOUNTS)
    await repositories.auth.audit({
      userId: req.actor!.id,
      role: req.actor!.role,
      action: "USER_ACCESS_CHANGED",
      result: "SUCCESS",
      metadata: { targetUserId: req.params.id, ...input },
    });
  if (input.status !== "ACTIVE") {
    const io = req.app.get("io") as Server | undefined;
    for (const socket of (await io?.fetchSockets?.()) ?? [])
      if (socket.data.actor?.id === req.params.id) socket.disconnect(true);
  }
  const adminRoom = (req.app.get("io") as Server | undefined)?.to("admin");
  if (input.status === "ACTIVE") {
    adminRoom?.emit("USER_ROLE_ASSIGNED", { userId: req.params.id, role: input.role });
    adminRoom?.emit("USER_ACTIVATED", {
      userId: req.params.id,
      role: input.role,
      status: "ACTIVE",
    });
  } else adminRoom?.emit("USER_SUSPENDED", { userId: req.params.id, status: input.status });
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
apiRouter.post("/demo/reset", requireRole("commander"), (req, res) => {
  if (env.DATA_MODE !== "demo")
    return res
      .status(409)
      .json({ error: { code: "DEMO_ONLY", message: "Demo controls are disabled in live mode" } });
  resetDemoStore();
  resetFleet();
  demoStore.auditEvents.unshift({
    id: randomUUID(),
    userId: req.actor!.id,
    role: req.actor!.role,
    action: "DEMO_RESET",
    result: "SUCCESS",
    occurredAt: new Date().toISOString(),
  });
  (req.app.get("io") as Server | undefined)?.emit("DEMO_RESET", {
    missionId: demoStore.missions[0]!.id,
  });
  res.json({ data: { reset: true } });
});

apiRouter.post("/payload-authorizations", requireRole("operator", "commander"), (req, res) => {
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
});
apiRouter.post("/payload-authorizations/:id/approve", requireRole("commander"), (req, res) => {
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
});
apiRouter.post("/missions/:id/commands", requireRole("operator", "commander"), (req, res) => {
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
});
