import { beforeAll, describe, expect, it } from "vitest";
import supertest from "supertest";
import { createApp } from "../src/app";
import { demoStore, type DemoUser } from "../src/store/demo-store";
import { hashSync } from "bcryptjs";

const app = createApp();
const login = (email: string) =>
  supertest(app).post("/api/auth/login").send({ email, password: "AegisDemo!2026" });

describe("admin and operations separation", () => {
  let admin = "";
  let operator = "";
  let commander = "";
  let observer = "";
  beforeAll(async () => {
    admin = (await login("admin@aegis.local")).body.data.token;
    operator = (await login("operator@aegis.local")).body.data.token;
    commander = (await login("commander@aegis.local")).body.data.token;
    observer = (await login("observer@aegis.local")).body.data.token;
  });

  it("does not take sign-ups without a database", async () => {
    await supertest(app)
      .post("/api/auth/register")
      .send({
        name: "Public User",
        email: "public@example.com",
        password: "StrongPass!2026",
        requestedRole: "operator",
      })
      .expect(409);
  });

  it("denies user management to operational users", async () => {
    await supertest(app)
      .get("/api/admin/users")
      .set("Authorization", `Bearer ${operator}`)
      .expect(403);
  });

  it("denies operational writes to administrators", async () => {
    await supertest(app)
      .post("/api/rescue-supply-missions/MISSING/authorize")
      .set("Authorization", `Bearer ${admin}`)
      .send({})
      .expect(403);
    await supertest(app)
      .post("/api/rescue-detections/DET-X/verify")
      .set("Authorization", `Bearer ${admin}`)
      .send({ decision: "false_detection" })
      .expect(403);
  });

  it("allows administrators to read user administration", async () => {
    await supertest(app)
      .get("/api/admin/users")
      .set("Authorization", `Bearer ${admin}`)
      .expect(200);
  });

  it("allows only an administrator to delete a suspended user with explicit confirmation", async () => {
    const target: DemoUser = {
      id: "SUSPENDED-DELETE-AUTH",
      email: "suspended-delete@aegis.local",
      passwordHash: hashSync("AegisDemo!2026", 4),
      displayName: "Suspended Delete Target",
      role: "operator",
      status: "SUSPENDED",
    };
    demoStore.users.push(target);

    await supertest(app)
      .delete(`/api/admin/users/${target.id}`)
      .send({ confirmation: "DELETE" })
      .expect(401);
    for (const token of [operator, commander, observer])
      await supertest(app)
        .delete(`/api/admin/users/${target.id}`)
        .set("Authorization", `Bearer ${token}`)
        .send({ confirmation: "DELETE" })
        .expect(403);
    await supertest(app)
      .delete(`/api/admin/users/${target.id}`)
      .set("Authorization", `Bearer ${admin}`)
      .send({ confirmation: "delete" })
      .expect(400);
    await supertest(app)
      .delete(`/api/admin/users/${target.id}`)
      .set("Authorization", `Bearer ${admin}`)
      .send({ confirmation: "DELETE" })
      .expect(200);

    expect(demoStore.users.some((user) => user.id === target.id)).toBe(false);
    expect(
      demoStore.auditEvents.some(
        (event) => event.action === "USER_DELETED" && event.targetId === target.id,
      ),
    ).toBe(true);
    await supertest(app)
      .delete(`/api/admin/users/${target.id}`)
      .set("Authorization", `Bearer ${admin}`)
      .send({ confirmation: "DELETE" })
      .expect(404);
  });

  it("rejects active, pending, unassigned, unknown, and self deletion", async () => {
    for (const account of [
      demoStore.users.find((user) => user.status === "ACTIVE" && user.role !== "admin")!,
      {
        id: "PENDING-DELETE-DENIED",
        email: "pending-delete@aegis.local",
        passwordHash: hashSync("AegisDemo!2026", 4),
        displayName: "Pending Delete Target",
        role: "unassigned" as const,
        status: "PENDING_EMAIL_VERIFICATION" as const,
      },
    ]) {
      if (!demoStore.users.includes(account)) demoStore.users.push(account);
      const response = await supertest(app)
        .delete(`/api/admin/users/${account.id}`)
        .set("Authorization", `Bearer ${admin}`)
        .send({ confirmation: "DELETE" })
        .expect(409);
      expect(response.body.error.code).toBe("USER_MUST_BE_SUSPENDED");
    }
    const self = await supertest(app)
      .delete("/api/admin/users/ADM-001")
      .set("Authorization", `Bearer ${admin}`)
      .send({ confirmation: "DELETE" })
      .expect(403);
    expect(self.body.error.code).toBe("SELF_DELETE_NOT_ALLOWED");
    await supertest(app)
      .delete("/api/admin/users/UNKNOWN-USER")
      .set("Authorization", `Bearer ${admin}`)
      .send({ confirmation: "DELETE" })
      .expect(404);
  });
});
