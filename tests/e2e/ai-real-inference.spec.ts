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

  await expect(page.getByText("Model ready", { exact: true })).toBeVisible({ timeout: 150_000 });
  await expect(page.getByText(/Person · \d+(\.\d+)?% AI confidence/)).toBeVisible();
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
  // Simulate the model being unavailable from both the bundled copy and the remote hub.
  await page.route(/(huggingface\.co|hf\.co|\/models\/)/, (route) =>
    route.abort("internetdisconnected"),
  );

  await page.goto("/detection");
  await page
    .locator('input[type="file"]')
    .setInputFiles(path.resolve("tests/fixtures/person-rescue.png"));

  await expect(page.getByText("Model error", { exact: true })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole("alert")).toContainText("AI_INFERENCE_FAILED");
  await expect(page.getByText("AI MODEL UNAVAILABLE", { exact: false })).toBeVisible();
  await expect(page.getByText("AI analysis completed: no supported object detected.")).toHaveCount(
    0,
  );
});

test("detects a person with no internet access (model, runtime and fonts are bundled)", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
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
  const external: string[] = [];
  await page.route(
    (url) => !["127.0.0.1", "localhost"].includes(url.hostname),
    (route) => {
      external.push(route.request().url());
      return route.abort("internetdisconnected");
    },
  );

  await page.goto("/detection");
  await page
    .locator('input[type="file"]')
    .setInputFiles(path.resolve("tests/fixtures/person-rescue.png"));

  await expect(page.getByText(/Person · \d+(\.\d+)?% AI confidence/)).toBeVisible({
    timeout: 90_000,
  });
  expect(external).toEqual([]);
});

test("both bundled flood videos run real person detection", async ({ page, request }) => {
  test.setTimeout(120_000);
  const login = await request.post("http://127.0.0.1:4100/api/auth/login", {
    data: { email: "operator@aegis.local", password: "AegisDemo!2026" },
  });
  const session = (await login.json()) as {
    data: { token: string; user: Record<string, unknown> };
  };
  await page.addInitScript((auth) => {
    sessionStorage.setItem("aegis.auth.token", auth.token);
    sessionStorage.setItem("aegis.auth.user", JSON.stringify(auth.user));
  }, session.data);
  await page.goto("/detection");
  await page.getByRole("button", { name: "Try flood video" }).click();
  await expect(page.getByText(/Person · \d+(\.\d+)?% AI confidence/).first()).toBeVisible({
    timeout: 90_000,
  });
  await expect(page.getByText(/AI-generated demo video/).first()).toBeVisible();

  await page.getByRole("button", { name: "Change source" }).click();
  await page.getByRole("menuitem", { name: /Real rescue video/ }).click();
  await expect(page.getByText(/Indian Air Force/).first()).toBeVisible();
  await page.getByRole("button", { name: "Scan for people" }).last().click();
  await expect(page.getByText(/Person · \d+(\.\d+)?% AI confidence/).first()).toBeVisible({
    timeout: 90_000,
  });
});
