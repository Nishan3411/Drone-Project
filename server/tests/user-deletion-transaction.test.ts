import type { Pool } from "mysql2/promise";
import { describe, expect, it, vi } from "vitest";
import { MySqlAuthRepository } from "../src/repositories/auth-repository";

describe("suspended-user deletion transaction safety", () => {
  it("rolls back and releases the connection when deletion work fails", async () => {
    const connection = {
      beginTransaction: vi.fn().mockResolvedValue(undefined),
      execute: vi
        .fn()
        .mockResolvedValueOnce([[{ id: "SUSPENDED-1", role: "operator", status: "SUSPENDED" }], []])
        .mockRejectedValueOnce(new Error("simulated database failure")),
      commit: vi.fn().mockResolvedValue(undefined),
      rollback: vi.fn().mockResolvedValue(undefined),
      release: vi.fn(),
    };
    const pool = { getConnection: vi.fn().mockResolvedValue(connection) } as unknown as Pool;
    const repository = new MySqlAuthRepository(pool);

    await expect(repository.deleteSuspendedUser("SUSPENDED-1", "ADMIN-1")).rejects.toThrow(
      "simulated database failure",
    );
    expect(connection.rollback).toHaveBeenCalledOnce();
    expect(connection.commit).not.toHaveBeenCalled();
    expect(connection.release).toHaveBeenCalledOnce();
  });
});
