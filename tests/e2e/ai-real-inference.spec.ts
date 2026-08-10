import path from "node:path";
import { expect, test } from "@playwright/test";

test("local fixture produces a genuine person inference", async ({ page, request }) => {
  test.setTimeout(180_000);
  const login = await request.post("http://127.0.0.1:4100/api/auth/login", {
    data: { email: "operator@aegis.local", password: "AegisDemo!2026" },
  });
  expect(login.ok()).toBeTruthy();
  const session = (await login.json()) as {
    data: { token: string; user: Record<string, unknown> };
  };
  await page.addInitScript((auth) => {
    sessionStorage.setItem("aegis.auth.token", auth.token);
    sessionStorage.setItem("aegis.auth.user", JSON.stringify(auth.user));
  }, session.data);

  await page.goto("/detection");
  await page
    .locator('input[type="file"]')
    .setInputFiles(path.resolve("tests/fixtures/person-rescue.png"));

  await expect(page.getByText("MODEL READY", { exact: true })).toBeVisible({ timeout: 150_000 });
  await expect(page.getByText(/PERSON - \d+(\.\d+)?%/)).toBeVisible();
  await expect(page.getByText(/YOLOv10n/).first()).toBeVisible();
  await expect(page.getByText("AI MODEL UNAVAILABLE", { exact: false })).toHaveCount(0);
});

test("model unavailability is not reported as no detection", async ({ page, request }) => {
  test.setTimeout(60_000);
  const login = await request.post("http://127.0.0.1:4100/api/auth/login", {
    data: { email: "operator@aegis.local", password: "AegisDemo!2026" },
  });
  expect(login.ok()).toBeTruthy();
  const session = (await login.json()) as {
    data: { token: string; user: Record<string, unknown> };
  };
  await page.addInitScript((auth) => {
    sessionStorage.setItem("aegis.auth.token", auth.token);
    sessionStorage.setItem("aegis.auth.user", JSON.stringify(auth.user));
  }, session.data);
  await page.route(/(huggingface\.co|hf\.co)/, (route) => route.abort("internetdisconnected"));

  await page.goto("/detection");
  await page
    .locator('input[type="file"]')
    .setInputFiles(path.resolve("tests/fixtures/person-rescue.png"));

  await expect(page.getByText("MODEL ERROR", { exact: true })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole("alert")).toContainText("AI_INFERENCE_FAILED");
  await expect(page.getByText("AI MODEL UNAVAILABLE", { exact: false })).toBeVisible();
  await expect(page.getByText("AI analysis completed: no supported object detected.")).toHaveCount(
    0,
  );
});
