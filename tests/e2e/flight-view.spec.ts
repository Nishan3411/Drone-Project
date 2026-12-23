import { expect, test } from "@playwright/test";

const apiBaseUrl = "http://127.0.0.1:4100/api";

test("map and missions: the 3D map loads offline and the planner opens beside it", async ({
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
  // A venue without internet: the map must not need anything but this app.
  await page.route(/maptiler\.com/, (route) => route.abort());

  await page.goto("/navigation");
  await expect(page.locator("canvas.maplibregl-canvas")).toBeVisible();
  await expect(page.getByText("© OpenStreetMap contributors")).toBeVisible();

  // This suite runs in live mode with no drone, so the page opens on planning.
  const planner = page.getByRole("region", { name: "Mission planner" });
  await expect(planner).toBeVisible();
  await planner.getByRole("button", { name: "Close the mission planner" }).click();
  await expect(planner).toBeHidden();
  await page.getByRole("button", { name: "Plan a mission" }).click();
  await expect(planner).toBeVisible();

  await expect(page.getByRole("button", { name: "3D" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "2D" }).click();
  await expect(page.getByRole("button", { name: "2D" })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Map layers" }).click();
  await expect(page.getByRole("button", { name: /Street map/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});
