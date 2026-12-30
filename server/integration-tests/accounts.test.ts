import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { db } from "../src/db/mysql";
import { testMailbox } from "../src/services/email";

/** Sign-up, approval, sign-in and recovery, against the real database. */
describe("accounts", () => {
  const run = randomUUID();
  const email = `signup-${run}@example.com`;
  const password = "FirstPass!2026";
  let app = createApp();
  let admin = "";
  let userId = "";

  const signIn = (secret: string, address = email) =>
    request(app).post("/api/auth/login").send({ email: address, password: secret });
  const signUp = (changes = {}) =>
    request(app)
      .post("/api/auth/register")
      .send({ name: "Sign Up", email, password, requestedRole: "operator", ...changes });
  const setAccess = (status: string, role = "operator") =>
    request(app)
      .patch(`/api/admin/users/${userId}`)
      .set("authorization", `Bearer ${admin}`)
      .send({ role, status });
  const lastLink = () => {
    const text = testMailbox.all().at(-1)!.text;
    const url = new URL(text.match(/https?:\/\/\S+\/verify-email\?\S+/)![0]);
    return { userId: url.searchParams.get("user"), token: url.searchParams.get("token") };
  };

  beforeAll(async () => {
    const response = await signIn("AegisDemo!2026", "admin@aegis.local");
    admin = response.body.data.token;
  });
  // A new app has fresh rate limits; they have their own test.
  beforeEach(() => {
    app = createApp();
  });
  afterAll(async () => {
    const [rows] = await db.query("SELECT id FROM users WHERE email LIKE ?", [`%${run}%`]);
    for (const { id } of rows as Array<{ id: string }>) {
      await db.execute("DELETE FROM audit_events WHERE user_id=?", [id]);
      await db.execute(
        "DELETE FROM audit_events WHERE JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.targetUserId'))=?",
        [id],
      );
      await db.execute("DELETE FROM users WHERE id=?", [id]);
    }
    await db.end();
  });

  it("rejects weak passwords and self-chosen administrator rights", async () => {
    expect((await signUp({ password: "short" })).status).toBe(400);
    expect((await signUp({ password: "alllowercase123" })).status).toBe(400);
    expect((await signUp({ requestedRole: "admin" })).status).toBe(400);
  });

  it("creates one account, even when the form is sent twice at once", async () => {
    const results = await Promise.all([signUp(), signUp({ email: ` ${email.toUpperCase()} ` })]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
    const created = results.find((result) => result.status === 201)!;
    expect(created.body.data).toEqual({ email, emailSent: true });
    const users = await request(app)
      .get("/api/admin/users")
      .set("authorization", `Bearer ${admin}`);
    const mine = users.body.data.filter((user: { email: string }) => user.email === email);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      role: "unassigned",
      requestedRole: "operator",
      status: "PENDING_EMAIL_VERIFICATION",
    });
    userId = mine[0].id;
  });

  it("lets nobody in before the email is confirmed and an administrator approves", async () => {
    expect((await signIn(password)).body.error.code).toBe("EMAIL_NOT_VERIFIED");
    expect((await signIn("WrongPass!2026")).body.error.code).toBe("INVALID_CREDENTIALS");
    expect((await setAccess("ACTIVE")).status).toBe(409);

    const first = lastLink();
    await request(app).post("/api/auth/register/resend").send({ email }).expect(202);
    const second = lastLink();
    const confirm = (link: object) => request(app).post("/api/auth/email/verify-link").send(link);
    // A newer link replaces the older one.
    expect((await confirm(first)).status).toBe(400);
    expect((await confirm(second)).status).toBe(200);
    expect((await confirm(second)).body.error.code).toBe("ALREADY_VERIFIED");

    expect((await signIn(password)).body.error.code).toBe("AWAITING_APPROVAL");
    expect((await setAccess("ACTIVE")).status).toBe(200);
    const entered = await signIn(password);
    expect(entered.status).toBe(200);
    // They chose this password themselves, so there is nothing to replace.
    expect(entered.body.data.user).toMatchObject({ role: "operator", mustChangePassword: false });
    expect(entered.body.data.user).not.toHaveProperty("passwordHash");
  });

  it("ends a suspended person's session at once, and lets them back after reactivation", async () => {
    const token = (await signIn(password)).body.data.token as string;
    const open = () => request(app).get("/api/missions").set("authorization", `Bearer ${token}`);
    expect((await open()).status).toBe(200);
    expect((await setAccess("SUSPENDED")).status).toBe(200);
    expect((await open()).status).toBe(401);
    expect((await signIn(password)).body.error.code).toBe("ACCOUNT_SUSPENDED");
    expect((await setAccess("ACTIVE")).status).toBe(200);
    // The old session stays closed.
    expect((await open()).status).toBe(401);
    expect((await signIn(password)).status).toBe(200);
  });

  it("resets a forgotten password once and closes other sessions", async () => {
    const token = (await signIn(password)).body.data.token as string;
    const forgot = (address: string) =>
      request(app).post("/api/auth/password/forgot").send({ email: address });
    const known = await forgot(email);
    const unknown = await forgot(`nobody-${run}@example.com`);
    expect(known.status).toBe(202);
    expect(known.body).toEqual(unknown.body);

    const code = testMailbox
      .all()
      .at(-1)!
      .text.match(/\b\d{6}\b/)![0];
    const reset = (secret: string) =>
      request(app)
        .post("/api/auth/password/reset")
        .send({ email, code: secret, password: "SecondPass!2026" });
    expect((await reset(code === "000000" ? "111111" : "000000")).status).toBe(400);
    expect((await reset(code)).status).toBe(204);
    expect((await reset(code)).status).toBe(400);
    expect((await signIn(password)).status).toBe(401);
    expect((await signIn("SecondPass!2026")).status).toBe(200);
    await request(app).get("/api/missions").set("authorization", `Bearer ${token}`).expect(401);
  });

  it("blocks password guessing without counting successful sign-ins", async () => {
    for (let index = 0; index < 12; index++)
      expect((await signIn("AegisDemo!2026", "operator@aegis.local")).status).toBe(200);
    let blocked;
    for (let index = 0; index < 11; index++) blocked = await signIn("WrongPass!2026");
    expect(blocked!.status).toBe(429);
    expect(blocked!.body.error.code).toBe("TOO_MANY_ATTEMPTS");
  }, 20_000);

  it("stops administrators from locking themselves out", async () => {
    const response = await request(app)
      .patch("/api/admin/users/ADM-001")
      .set("authorization", `Bearer ${admin}`)
      .send({ role: "operator", status: "SUSPENDED" });
    expect(response.body.error.code).toBe("SELF_CHANGE_NOT_ALLOWED");
  });
});
