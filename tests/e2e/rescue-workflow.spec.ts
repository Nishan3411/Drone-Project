import { expect, test } from "@playwright/test";

test("verified target creates and completes a simulated supply mission", async ({
  page,
  request,
}) => {
  const login = await request.post("http://127.0.0.1:4000/api/auth/login", {
    data: { email: "commander@aegis.local", password: "AegisDemo!2026" },
  });
  expect(login.ok()).toBeTruthy();
  const session = (await login.json()) as {
    data: { token: string; user: { id: string; email: string; name: string; role: string } };
  };
  const apiHeaders = { Authorization: `Bearer ${session.data.token}` };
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
  const ingested = await request.post("http://127.0.0.1:4000/api/rescue-detections", {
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
  const verified = await request.post(
    `http://127.0.0.1:4000/api/rescue-detections/${detectionId}/verify`,
    { headers: apiHeaders, data: { decision: "confirmed_person" } },
  );
  expect(verified.ok()).toBeTruthy();

  await page.addInitScript((auth) => {
    sessionStorage.setItem("aegis.auth.token", auth.token);
    sessionStorage.setItem("aegis.auth.user", JSON.stringify(auth.user));
  }, session.data);
  await page.goto("/alerts");
  const rescueRow = page.locator("tbody tr").filter({ hasText: "22.3999 N, 73.2999 E" }).first();
  await expect(rescueRow).toBeVisible();
  await rescueRow.getByRole("button", { name: "Inspect" }).click();
  await expect(page.getByText("RESCUE-77")).toBeVisible();

  await page.getByLabel("Required payload").selectOption("medicine");
  await page.getByLabel("Quantity").fill("2");
  await page.getByRole("button", { name: "Create Supply Mission" }).click();
  await expect(page.getByText("PENDING", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Authorize Simulated Delivery" }).click();
  await page.getByRole("button", { name: "Dispatch Supply — Simulation" }).click();
  await page.getByRole("button", { name: "Confirm Simulated Delivery" }).click();
  await expect(page.getByText("SIMULATED DELIVERY CONFIRMED", { exact: true })).toBeVisible();
});
