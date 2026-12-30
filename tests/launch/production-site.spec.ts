import { expect, test, type Page } from "@playwright/test";

const CONSOLE_PAGES = [
  "/dashboard",
  "/drones",
  "/detection",
  "/alerts",
  "/navigation",
  "/history",
  "/analytics",
  "/responder",
  "/settings",
];

/** Everything a visitor's browser would complain about: script errors, blocked or failed files. */
function collectProblems(page: Page) {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(`script error: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console: ${message.text()}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });
  return problems;
}

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel(/email/i).first().fill(email);
  await page.locator('input[type="password"]').first().fill("AegisDemo!2026");
  await page.locator('button[type="submit"]').first().click();
  await expect(page).not.toHaveURL(/login/);
}

test("signed-out visitors get the landing page and are asked to sign in elsewhere", async ({
  page,
}) => {
  const problems = collectProblems(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Start guided demo" })).toBeVisible();
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/login/);
  expect(problems).toEqual([]);
});

for (const [device, viewport] of [
  ["desktop", { width: 1440, height: 900 }],
  ["phone", { width: 390, height: 844 }],
] as const)
  for (const theme of ["dark", "light"] as const)
    test(`every page works on a ${device} in ${theme}`, async ({ page }, info) => {
      const problems = collectProblems(page);
      await page.setViewportSize(viewport);
      await page.addInitScript(
        (value) => localStorage.setItem("aegis.view.v1", JSON.stringify({ theme: value })),
        theme,
      );
      await signIn(page, "commander@aegis.local");
      for (const path of CONSOLE_PAGES) {
        await page.goto(path);
        await expect(page).toHaveURL(new RegExp(path));
        await expect(page.locator("main, h1, h2").first()).toBeVisible();
        await page.waitForTimeout(1_200);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        if (overflow > 0) problems.push(`${path} is ${overflow}px wider than the screen`);
        await page.screenshot({ path: info.outputPath(`${path.slice(1)}.png`) });
      }
      expect(problems).toEqual([]);
    });

test("an administrator reaches the admin console", async ({ page }, info) => {
  const problems = collectProblems(page);
  await signIn(page, "admin@aegis.local");
  await expect(page).toHaveURL(/admin/);
  await page.waitForTimeout(1_500);
  await page.screenshot({ path: info.outputPath("admin.png") });
  expect(problems).toEqual([]);
});

test("the guided demo completes a rescue without a single error", async ({ page }) => {
  const problems = collectProblems(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Start guided demo" }).click();
  await expect(page).toHaveURL(/history/, { timeout: 150_000 });
  await expect(page.getByText(/delivered/i).first()).toBeVisible({ timeout: 20_000 });
  expect(problems).toEqual([]);
});

test("the scout searches the whole area and comes back on order", async ({ page }) => {
  const problems = collectProblems(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, "commander@aegis.local");
  await page.goto("/navigation");
  await page.getByRole("button", { name: "Search whole area" }).click();
  const search = page.getByRole("region", { name: "Whole-area search" });
  await expect(search.getByRole("status")).toHaveText("Searching", { timeout: 40_000 });
  await expect(search.getByText(/^[1-9]\d*%$/)).toBeVisible();
  await search.getByRole("button", { name: "Return to base" }).click();
  await expect(search.getByRole("status")).toHaveText("Waiting at base", { timeout: 40_000 });
  await search.getByRole("button", { name: "Fly the usual route" }).click();
  await expect(page.getByRole("button", { name: "Search whole area" })).toBeVisible();
  expect(problems).toEqual([]);
});
