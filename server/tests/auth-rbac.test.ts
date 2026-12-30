import jwt from "jsonwebtoken";
import supertest from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { env } from "../src/config/env";
import { authenticateSocket, demoAuthenticationAllowed } from "../src/services/auth-session";

const app = createApp();

async function login(email: string, password = "AegisDemo!2026") {
  return supertest(app).post("/api/auth/login").send({ email, password });
}

describe("authentication and RBAC", () => {
  it("rejects unauthenticated and invalid-token API requests", async () => {
    await supertest(app).get("/api/missions").expect(401);
    await supertest(app).get("/api/missions").set("Authorization", "Bearer invalid").expect(401);
  });

  it("logs in with a valid password and returns generic failures", async () => {
    const valid = await login("operator@aegis.local");
    expect(valid.status).toBe(200);
    expect(valid.body.data.user).not.toHaveProperty("passwordHash");
    const wrong = await login("operator@aegis.local", "WrongPassword!2026");
    const unknown = await login("unknown@aegis.local");
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });

  it("rejects expired or inactive sessions and revokes logout tokens", async () => {
    const expired = jwt.sign({ id: "OPS-114", role: "operator", sid: "expired" }, env.JWT_SECRET, {
      expiresIn: -1,
    });
    await supertest(app).get("/api/missions").set("Authorization", `Bearer ${expired}`).expect(401);
    const session = await login("operator@aegis.local");
    const token = session.body.data.token as string;
    await supertest(app)
      .post("/api/auth/logout")
      .set("Authorization", `Bearer ${token}`)
      .expect(204);
    await supertest(app).get("/api/missions").set("Authorization", `Bearer ${token}`).expect(401);
  });

  it("enforces operator, commander and administrator permissions", async () => {
    const operator = (await login("operator@aegis.local")).body.data.token as string;
    const commander = (await login("commander@aegis.local")).body.data.token as string;
    const admin = (await login("admin@aegis.local")).body.data.token as string;
    await supertest(app)
      .post("/api/rescue-detections/DET-X/verify")
      .set("Authorization", `Bearer ${admin}`)
      .send({ decision: "false_detection" })
      .expect(403);
    await supertest(app)
      .post("/api/rescue-supply-missions")
      .set("Authorization", `Bearer ${admin}`)
      .send({})
      .expect(403);
    await supertest(app)
      .post("/api/rescue-supply-missions/MISSING/authorize")
      .set("Authorization", `Bearer ${operator}`)
      .send({})
      .expect(403);
    await supertest(app)
      .post("/api/rescue-supply-missions/MISSING/authorize")
      .set("Authorization", `Bearer ${commander}`)
      .send({})
      .expect(404);
    await supertest(app)
      .get("/api/admin/users")
      .set("Authorization", `Bearer ${admin}`)
      .expect(200);
    await supertest(app)
      .put("/api/admin/settings/demo-banner")
      .set("Authorization", `Bearer ${admin}`)
      .send({ enabled: true })
      .expect(200);
  });

  it("has no observer role any more", async () => {
    const admin = (await login("admin@aegis.local")).body.data.token as string;
    expect((await login("observer@aegis.local")).status).toBe(401);
    await supertest(app).post("/api/auth/demo").send({ role: "observer" }).expect(400);
    await supertest(app)
      .patch("/api/admin/users/OPS-114")
      .set("Authorization", `Bearer ${admin}`)
      .send({ role: "observer", status: "ACTIVE" })
      .expect(400);
  });

  it("authenticates socket handshakes and rejects missing tokens", async () => {
    const missingSocket = { handshake: { auth: {} }, data: {} };
    const missing = await new Promise<Error | undefined>((resolve) => {
      void authenticateSocket(missingSocket as never, resolve);
    });
    expect(missing?.message).toBe("Authentication required");

    const token = (await login("operator@aegis.local")).body.data.token as string;
    const socket = { handshake: { auth: { token } }, data: {} };
    const accepted = await new Promise<Error | undefined>((resolve) => {
      void authenticateSocket(socket as never, resolve);
    });
    expect(accepted).toBeUndefined();
    expect(socket.data).toHaveProperty("actor");
  });

  it("keeps demo authentication explicitly available only in demo mode", async () => {
    const response = await supertest(app).post("/api/auth/demo");
    expect(env.DATA_MODE).toBe("demo");
    expect(response.status).toBe(200);
    expect(response.body.data.mode).toBe("demo");
    expect(demoAuthenticationAllowed("live")).toBe(false);
  });

  it("lets demo sign-in pick a non-admin role but never admin", async () => {
    const commander = await supertest(app).post("/api/auth/demo").send({ role: "commander" });
    expect(commander.status).toBe(200);
    expect(commander.body.data.user.role).toBe("commander");
    const admin = await supertest(app).post("/api/auth/demo").send({ role: "admin" });
    expect(admin.status).toBe(400);
  });

  it("does not pretend to send recovery emails for in-memory demo accounts", async () => {
    const forgot = await supertest(app)
      .post("/api/auth/password/forgot")
      .send({ email: "unknown@aegis.local" });
    expect(forgot.status).toBe(409);
    expect(forgot.body.error.code).toBe("ACCOUNTS_NEED_DATABASE");
    const options = await supertest(app).get("/api/auth/options").expect(200);
    expect(options.body.data).toEqual({ signUp: false, demo: true });
  });

  it("explains a suspended account only to someone who knows its password", async () => {
    const admin = (await login("admin@aegis.local")).body.data.token as string;
    const operator = (await login("operator@aegis.local")).body.data.token as string;
    const setStatus = (status: string) =>
      supertest(app)
        .patch("/api/admin/users/OPS-114")
        .set("Authorization", `Bearer ${admin}`)
        .send({ role: "operator", status })
        .expect(200);
    await setStatus("SUSPENDED");
    // The session that was already open ends at once.
    await supertest(app)
      .get("/api/missions")
      .set("Authorization", `Bearer ${operator}`)
      .expect(401);
    const right = await login("operator@aegis.local");
    expect(right.status).toBe(403);
    expect(right.body.error.code).toBe("ACCOUNT_SUSPENDED");
    expect((await login("operator@aegis.local", "WrongPassword!2026")).status).toBe(401);
    await setStatus("ACTIVE");
    expect((await login("operator@aegis.local")).status).toBe(200);
  });
});
