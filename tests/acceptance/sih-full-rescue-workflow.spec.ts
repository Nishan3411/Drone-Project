import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import {
  expect,
  request as playwrightRequest,
  test,
  type APIRequestContext,
} from "@playwright/test";

const apiUrl = "http://127.0.0.1:4200";
const fixture = path.resolve("tests/fixtures/person-rescue.png");
const jwtSecret = "acceptance-test-jwt-secret-not-for-production-123456";
let backend: ChildProcess | undefined;
let api: APIRequestContext;

async function waitForReady() {
  await expect
    .poll(
      async () => {
        try {
          return (await fetch(`${apiUrl}/health/ready`)).status;
        } catch {
          return 0;
        }
      },
      { timeout: 30_000 },
    )
    .toBe(200);
}

async function startBackend() {
  backend = spawn(
    process.execPath,
    [path.resolve("node_modules/tsx/dist/cli.mjs"), "server/src/server.ts"],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: "test",
        DATA_MODE: "simulator",
        DRONE_PROVIDER: "simulator",
        PORT: "4200",
        CLIENT_URL: "http://127.0.0.1:8280",
        JWT_SECRET: jwtSecret,
        RESEND_API_KEY: "",
        RESEND_FROM_EMAIL: "",
        EMAIL_WEBHOOK_URL: "",
        TELEMETRY_PERSIST_EVERY: "1",
      },
      stdio: "ignore",
    },
  );
  await waitForReady();
}

async function stopBackend() {
  const processToStop = backend;
  backend = undefined;
  if (!processToStop || processToStop.exitCode !== null) return;
  processToStop.kill("SIGTERM");
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 10_000);
    processToStop.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function login(email: string) {
  const response = await api.post("/api/auth/login", {
    data: { email, password: "AegisDemo!2026" },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json()).data as {
    token: string;
    user: { id: string; email: string; name: string; role: string };
  };
}

async function call<T = Record<string, unknown>>(
  method: "get" | "post",
  route: string,
  token: string,
  data?: unknown,
): Promise<T> {
  const response = await api[method](route, {
    headers: { Authorization: `Bearer ${token}` },
    ...(data === undefined ? {} : { data }),
  });
  expect(response.ok(), `${method.toUpperCase()} ${route}: ${await response.text()}`).toBeTruthy();
  return ((await response.json()) as { data: T }).data;
}

async function pollMission(token: string, missionId: string, status: string) {
  await expect
    .poll(async () => (await call("get", `/api/missions/${missionId}`, token)).status, {
      timeout: 30_000,
    })
    .toBe(status);
  return call("get", `/api/missions/${missionId}`, token);
}

test.beforeAll(async () => {
  api = await playwrightRequest.newContext({ baseURL: apiUrl });
  await startBackend();
});

test.afterAll(async () => {
  await api.dispose();
  await stopBackend();
});

for (const run of [1, 2, 3]) {
  test(`continuous genuine rescue acceptance run ${run}`, async ({ page }) => {
    const operator = await login("operator@aegis.local");
    const commander = await login("commander@aegis.local");

    await page.addInitScript((session) => {
      sessionStorage.setItem("aegis.auth.token", session.token);
      sessionStorage.setItem("aegis.auth.user", JSON.stringify(session.user));
    }, operator);
    await page.goto("/detection");

    await page.locator('input[type="file"]').setInputFiles(fixture);
    await expect(page.getByText("Model ready", { exact: true })).toBeVisible({ timeout: 150_000 });
    await expect(page.getByText(/Person · \d+(\.\d+)?% AI confidence/)).toBeVisible();
    await expect(page.getByText(/YOLOv10n/).first()).toBeVisible();
    await page.getByRole("button", { name: "Change source" }).click();
    await page.getByRole("menuitem", { name: /location \+ photo/i }).click();
    await expect(page.getByText("Your device location", { exact: true })).toBeVisible();
    const ingestResponse = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/rescue-detections") &&
        response.request().method() === "POST" &&
        response.ok(),
    );
    await page.getByRole("button", { name: "Confirm this location" }).click();
    const ingested = (
      (await (await ingestResponse).json()) as {
        data: { id: string; className: string; confidence: number };
      }
    ).data;
    expect(ingested.className).toBe("person");
    expect(ingested.confidence).toBeGreaterThanOrEqual(0.5);
    expect(ingested.modelName).toBeTruthy();
    expect(ingested.timestamp).toBeTruthy();
    expect(ingested.source).toBe("image");

    const verifyResponse = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/rescue-detections/${ingested.id}/verify`) && response.ok(),
    );
    await page.getByRole("button", { name: "Confirm person", exact: true }).click();
    const verification = (
      (await (await verifyResponse).json()) as {
        data: {
          detection: { status: string; verifiedBy: string; verificationReason: string };
          alert: { id: string };
        };
      }
    ).data;
    expect(verification.detection.status).toBe("confirmed_person");
    expect(verification.detection.verifiedBy).toBe(operator.user.id);
    expect(verification.detection.verifiedAt).toBeTruthy();
    expect(verification.detection.verificationReason).toBeTruthy();
    const alert = verification.alert;
    expect(alert.detectionId).toBe(ingested.id);
    expect(alert.status).toBe("CREATED");

    await call("post", `/api/alerts/${alert.id}/acknowledge`, operator.token, {});
    await call("post", `/api/alerts/${alert.id}/assign`, commander.token, {
      operatorId: operator.user.id,
    });
    await call("post", `/api/alerts/${alert.id}/start`, operator.token, {});

    const mission = await call("post", "/api/missions", operator.token, {
      name: `SIH Acceptance Rescue ${run}`,
      type: "Emergency Supply Delivery",
      operationArea: "Acceptance Test Sector",
      alertId: alert.id,
      priority: "CRITICAL",
    });
    expect(mission.alertId).toBe(alert.id);
    expect(mission.detectionId).toBe(ingested.id);
    await call("post", `/api/missions/${mission.id}/assign`, commander.token, {
      operatorId: operator.user.id,
    });

    const route = [
      { name: "Waypoint 1", action: "NAVIGATE", lat: 22.2955, lng: 73.3605, altitude: 40 },
      { name: "Waypoint 2", action: "NAVIGATE", lat: 22.2957, lng: 73.3607, altitude: 45 },
      { name: "Target", action: "TARGET", lat: 22.2959, lng: 73.3609, altitude: 35 },
    ];
    for (const waypoint of route)
      await call("post", `/api/missions/${mission.id}/waypoints`, operator.token, waypoint);
    const waypoints = await call<Array<{ sequence: number }>>(
      "get",
      `/api/missions/${mission.id}/waypoints`,
      operator.token,
    );
    expect(waypoints.map((item) => Number(item.sequence))).toEqual([1, 2, 3]);
    const validation = await call(
      "post",
      `/api/missions/${mission.id}/validate-route`,
      operator.token,
      {},
    );
    expect(validation.valid).toBe(true);
    await call("post", `/api/missions/${mission.id}/submit`, operator.token, {});
    const authorized = await call(
      "post",
      `/api/missions/${mission.id}/authorize`,
      commander.token,
      {},
    );
    expect(authorized.status).toBe("AUTHORIZED");
    expect(authorized.authorizedBy).toBe(commander.user.id);
    expect(authorized.authorizedAt).toBeTruthy();

    const supply = await call("post", "/api/rescue-supply-missions", operator.token, {
      missionId: mission.id,
      detectionId: ingested.id,
      targetId: ingested.id,
      payloadId: "PL-02",
      payloadKind: "food",
      quantity: 2,
      confidence: ingested.confidence * 100,
      location: {
        lat: 22.2954808,
        lng: 73.3604398,
        accuracyMeters: 10,
        timestamp: new Date().toISOString(),
        source: "device_gps",
        operatorConfirmed: true,
      },
    });
    expect(supply.totalWeightKg).toBeLessThanOrEqual(supply.capacityKg);
    await call("post", `/api/rescue-supply-missions/${supply.id}/authorize`, commander.token, {});
    await call("post", `/api/rescue-supply-missions/${supply.id}/dispatch`, commander.token, {});

    await page.goto("/navigation");
    await page.reload();
    await page.getByRole("button").filter({ hasText: mission.id }).click();
    await expect(page.getByText("Simulator drone", { exact: true })).toBeVisible();
    await expect(page.getByText("Waiting for telemetry", { exact: true })).toBeVisible();
    const dispatch = await call(
      "post",
      `/api/missions/${mission.id}/dispatch`,
      commander.token,
      {},
    );
    expect(dispatch.command.status).toBe("ACKNOWLEDGED");
    await expect(page.getByText("Connected", { exact: true }).first()).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByText(/Flight: (NAVIGATING|HOVERING|TARGET_REACHED)/)).toBeVisible();
    await pollMission(commander.token, mission.id, "COMPLETED");

    const telemetry = await call<Array<{ missionId: string; sequence: number }>>(
      "get",
      `/api/missions/${mission.id}/telemetry`,
      commander.token,
    );
    expect(telemetry.length).toBeGreaterThan(0);
    expect(telemetry.every((sample) => sample.missionId === mission.id)).toBe(true);
    expect(telemetry.every((sample) => Number.isFinite(Number(sample.sequence)))).toBe(true);
    const events = await call<Array<{ type: string }>>(
      "get",
      `/api/missions/${mission.id}/events`,
      commander.token,
    );
    expect(events.filter((event) => event.type === "WAYPOINT_REACHED")).toHaveLength(3);
    expect(events.some((event) => event.type === "TARGET_REACHED")).toBe(true);
    expect(events.some((event) => event.type === "DRONE_MISSION_COMPLETED")).toBe(true);
    const targets = await call(
      "get",
      `/api/missions/${mission.id}/rescue-targets`,
      commander.token,
    );
    expect(targets[0].status).toBe("DELIVERED");
    const evidence = await call(
      "get",
      `/api/missions/${mission.id}/delivery-evidence`,
      commander.token,
    );
    expect(evidence).toHaveLength(1);
    expect(evidence[0]).toMatchObject({
      missionId: mission.id,
      supplyMissionId: supply.id,
      targetId: ingested.id,
      finalStatus: "DELIVERED",
    });

    await call("post", `/api/alerts/${alert.id}/resolve`, operator.token, {
      resolutionNote: `Acceptance run ${run}: provider-confirmed delivery completed.`,
    });
    const resolvedBeforeRestart = await call("get", `/api/alerts/${alert.id}`, operator.token);
    expect(resolvedBeforeRestart.status).toBe("RESOLVED");

    await expect(
      page.getByText(/^\s*(Live drone link|Waiting for drone link)\s*$/).first(),
    ).toBeVisible();
    await stopBackend();
    await expect(page.getByText("Waiting for drone link", { exact: true }).first()).toBeVisible({
      timeout: 15_000,
    });
    await startBackend();
    await expect(
      page.getByText(/^\s*(Live drone link|Waiting for drone link)\s*$/).first(),
    ).toBeVisible({
      timeout: 20_000,
    });

    const recoveredMission = await call("get", `/api/missions/${mission.id}`, commander.token);
    expect(recoveredMission.status).toBe("COMPLETED");
    expect(recoveredMission.waypoints).toHaveLength(3);
    const recoveredAlert = await call("get", `/api/alerts/${alert.id}`, operator.token);
    expect(recoveredAlert.status).toBe("RESOLVED");
    const recoveredEvidence = await call(
      "get",
      `/api/missions/${mission.id}/delivery-evidence`,
      commander.token,
    );
    expect(recoveredEvidence).toHaveLength(1);
    const recoveredCommands = await call<Array<{ command: string }>>(
      "get",
      `/api/missions/${mission.id}/drone-commands`,
      commander.token,
    );
    expect(recoveredCommands.filter((command) => command.command === "START_MISSION")).toHaveLength(
      1,
    );
    expect(
      recoveredCommands.filter((command) => command.command === "SIMULATED_PAYLOAD_RELEASE"),
    ).toHaveLength(1);
  });
}
