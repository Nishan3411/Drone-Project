import { expect, test } from "@playwright/test";

const apiBaseUrl = "http://127.0.0.1:4100/api";

test("verified target creates and completes a simulated supply mission", async ({
  page,
  request,
}) => {
  const login = await request.post(`${apiBaseUrl}/auth/login`, {
    data: { email: "commander@aegis.local", password: "AegisDemo!2026" },
  });
  expect(login.ok()).toBeTruthy();
  const session = (await login.json()) as {
    data: { token: string; user: { id: string; email: string; name: string; role: string } };
  };
  const apiHeaders = { Authorization: `Bearer ${session.data.token}` };
  const reset = await request.post(`${apiBaseUrl}/demo/reset`, { headers: apiHeaders });
  expect(reset.ok()).toBeTruthy();
  const detectionId = `DET-E2E-${Date.now()}`;
  const detection = {
    detectionId,
    trackId: "Person #77",
    objectType: "person",
    classId: 0,
    className: "person",
    confidence: 0.968,
    needsReview: false,
    bbox: { x: 10, y: 20, width: 100, height: 200 },
    timestamp: new Date().toISOString(),
    frameId: "e2e-frame",
    source: "image",
    activity: "movement_detected",
    status: "awaiting_verification",
  };
  const ingested = await request.post(`${apiBaseUrl}/rescue-detections`, {
    headers: apiHeaders,
    data: {
      missionId: "AG-2026-042",
      detection,
      location: {
        lat: 22.3999,
        lng: 73.2999,
        accuracyMeters: null,
        timestamp: new Date().toISOString(),
        source: "simulated",
        operatorConfirmed: false,
      },
    },
  });
  expect(ingested.ok()).toBeTruthy();
  const verified = await request.post(`${apiBaseUrl}/rescue-detections/${detectionId}/verify`, {
    headers: apiHeaders,
    data: { decision: "confirmed_person" },
  });
  expect(verified.ok()).toBeTruthy();

  await page.addInitScript((auth) => {
    sessionStorage.setItem("aegis.auth.token", auth.token);
    sessionStorage.setItem("aegis.auth.user", JSON.stringify(auth.user));
  }, session.data);
  await page.goto("/alerts");
  const rescueRow = page
    .locator("tbody tr")
    .filter({ hasText: "RESCUE ALERT - OPERATOR VERIFIED" })
    .first();
  await expect(rescueRow).toBeVisible();
  await rescueRow.getByRole("button", { name: "Inspect" }).click();
  await expect(page.getByRole("dialog").getByText("RESCUE-77").first()).toBeVisible();

  await page.getByRole("button", { name: "Acknowledge alert" }).click();
  await page.getByRole("button", { name: "Assign to me" }).click();
  await page.getByRole("button", { name: "Start response" }).click();
  await page.getByRole("button", { name: "Create response mission" }).click();

  await page.getByLabel("Required payload").selectOption("medicine");
  await page.getByLabel("Quantity").fill("2");
  await page.getByRole("button", { name: "Create Supply Mission" }).click();
  await expect(
    page.getByRole("dialog").getByText("Pending", { exact: true }).first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Authorize Simulated Delivery" }).click();
  await page.getByRole("button", { name: "Dispatch Supply — Simulation" }).click();
  await page.getByRole("button", { name: "Confirm Simulated Delivery" }).click();
  await expect(page.getByText("Simulated delivery confirmed", { exact: true })).toBeVisible();
  await page
    .getByLabel("Resolution note")
    .fill("Supplies delivered and rescue target transferred safely.");
  await page.getByRole("button", { name: "Resolve alert" }).click();
  await expect(
    page.getByRole("dialog").getByText("Resolved", { exact: true }).first(),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator("tbody tr").filter({ hasText: "RESOLVED" }).first()).toBeVisible();

  await page.goto("/navigation");
  await expect(page.getByText("Mission Planner")).toBeVisible();
  await page.getByRole("button").filter({ hasText: "DRAFT" }).first().click();
  await page.getByLabel("Waypoint name").fill("Approach");
  await page.getByLabel("Latitude").fill("22.2954");
  await page.getByLabel("Longitude").fill("73.3604");
  await page.getByLabel("Altitude").fill("50");
  await page.getByRole("button", { name: "Add waypoint" }).click();
  await page.getByLabel("Waypoint name").fill("Target");
  await page.getByLabel("Latitude").fill("22.3000");
  await page.getByLabel("Longitude").fill("73.3650");
  await page.getByLabel("Altitude").fill("45");
  await page.getByLabel("Waypoint action").selectOption("TARGET");
  await page.getByRole("button", { name: "Add waypoint" }).click();
  await page.getByRole("button", { name: "Validate route" }).click();
  await page.getByRole("button", { name: "Save mission as pending" }).click();
  await page.getByRole("button", { name: "Assign to me" }).click();
  await page.getByRole("button", { name: "Authorize mission" }).click();
  await expect(page.getByText("Authorized", { exact: true }).first()).toBeVisible();
});
