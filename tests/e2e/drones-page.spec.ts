import { expect, test } from "@playwright/test";

const apiBaseUrl = "http://127.0.0.1:4100/api";

test("drones page shows the scout and the courier, and the old payload page leads to it", async ({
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
  await page.addInitScript((auth) => {
    sessionStorage.setItem("aegis.auth.token", auth.token);
    sessionStorage.setItem("aegis.auth.user", JSON.stringify(auth.user));
  }, session.data);

  await page.goto("/drones");
  await expect(page.getByRole("heading", { level: 1, name: "Drones" })).toBeVisible();

  const scout = page.locator("#drone-scout");
  await expect(scout).toContainText("Drone 1 · Scout");
  await expect(scout.getByRole("tab", { name: "Flight controls" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await scout.getByRole("tab", { name: "Flight data" }).click();
  await expect(scout.getByRole("heading", { name: "Flight data" })).toBeVisible();

  // This suite runs the console in live mode, which has no courier simulation: the page says so
  // rather than showing sample data.
  const courier = page.locator("#drone-courier");
  await expect(courier).toContainText("Drone 2 · Courier");
  await expect(courier.getByRole("heading", { name: "Not connected" })).toBeVisible();

  await page.goto("/payload");
  await expect(page).toHaveURL(/\/drones\?drone=courier$/);

  await page.goto("/dashboard");
  await page.getByRole("link", { name: "Scout drone details" }).click();
  await expect(page).toHaveURL(/\/drones\?drone=scout$/);
});
