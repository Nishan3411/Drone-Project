import { expect, test } from "@playwright/test";
import { io } from "socket.io-client";

// Named to run last: it deletes the demo commander, which the other tests sign in with.
const apiBaseUrl = "http://127.0.0.1:4100/api";

test("administrator confirms permanent deletion and another admin updates by Socket.IO", async ({
  page,
  request,
  browser,
}) => {
  const login = await request.post(`${apiBaseUrl}/auth/login`, {
    data: { email: "admin@aegis.local", password: "AegisDemo!2026" },
  });
  expect(login.ok()).toBeTruthy();
  const session = (await login.json()) as {
    data: {
      token: string;
      user: { id: string; email: string; displayName: string; role: string };
    };
  };
  const headers = { Authorization: `Bearer ${session.data.token}` };
  const operatorLogin = await request.post(`${apiBaseUrl}/auth/login`, {
    data: { email: "operator@aegis.local", password: "AegisDemo!2026" },
  });
  const operatorToken = ((await operatorLogin.json()) as { data: { token: string } }).data.token;
  let operationalUserReceivedDeletion = false;
  const operatorSocket = io("http://127.0.0.1:4100", {
    transports: ["websocket"],
    auth: { token: operatorToken },
  });
  operatorSocket.on("USER_DELETED", () => {
    operationalUserReceivedDeletion = true;
  });
  await new Promise<void>((resolve, reject) => {
    operatorSocket.once("connect", resolve);
    operatorSocket.once("connect_error", reject);
  });
  const suspended = await request.patch(`${apiBaseUrl}/admin/users/CMD-201`, {
    headers,
    data: { role: "commander", status: "SUSPENDED" },
  });
  expect(suspended.ok()).toBeTruthy();

  await page.addInitScript((auth) => {
    sessionStorage.setItem("aegis.auth.token", auth.token);
    sessionStorage.setItem("aegis.auth.user", JSON.stringify(auth.user));
  }, session.data);
  const secondContext = await browser.newContext();
  await secondContext.addInitScript((auth) => {
    sessionStorage.setItem("aegis.auth.token", auth.token);
    sessionStorage.setItem("aegis.auth.user", JSON.stringify(auth.user));
  }, session.data);
  const secondAdmin = await secondContext.newPage();
  await secondAdmin.goto("/admin");
  await secondAdmin.getByRole("button", { name: "SUSPENDED", exact: true }).click();
  const secondAdminRow = secondAdmin.getByRole("row", { name: /commander@aegis\.local/ });
  await expect(secondAdminRow).toBeVisible();
  await page.goto("/admin");
  await page.getByRole("button", { name: "SUSPENDED", exact: true }).click();
  const row = page.getByRole("row", { name: /commander@aegis\.local/ });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Delete User" }).click();

  const finalDelete = page.getByRole("button", { name: "Delete Permanently" });
  await expect(finalDelete).toBeDisabled();
  await page.getByLabel("Type DELETE to confirm").fill("delete");
  await expect(finalDelete).toBeDisabled();
  await page.getByLabel("Type DELETE to confirm").fill("DELETE");
  await expect(finalDelete).toBeEnabled();
  await finalDelete.click();

  await expect(page.getByRole("status")).toContainText("Suspended user deleted successfully.");
  await expect(row).toHaveCount(0);
  await expect(secondAdminRow).toHaveCount(0);
  await page.waitForTimeout(250);
  expect(operationalUserReceivedDeletion).toBe(false);
  const users = await request.get(`${apiBaseUrl}/admin/users`, { headers });
  expect(users.ok()).toBeTruthy();
  expect(((await users.json()) as { data: Array<{ id: string }> }).data).not.toContainEqual(
    expect.objectContaining({ id: "CMD-201" }),
  );
  await secondContext.close();
  operatorSocket.disconnect();
});
