import type { Server } from "socket.io";
import { demoStore } from "../store/demo-store";
import { env } from "../config/env";
import { repositories } from "../repositories";

let sequence = 0;
const emittedCommands = new Set<string>();

export function registerMissionSocket(io: Server) {
  io.on("connection", (socket) => {
    socket.emit("connection:status", { status: "CONNECTED", serverTime: new Date().toISOString() });
    const connectedActor = socket.data.actor as { id: string; role: string } | undefined;
    if (connectedActor?.role === "admin") void socket.join("admin");
    socket.on("mission:join", async (missionId: unknown) => {
      try {
        await joinMission(missionId);
      } catch (error) {
        console.error("mission:join failed", error);
        socket.emit("mission:denied", { code: "MISSION_JOIN_FAILED" });
      }
    });
    async function joinMission(missionId: unknown) {
      const actor = socket.data.actor as { id: string; role: string } | undefined;
      if (!actor) return socket.emit("mission:denied", { code: "AUTHENTICATION_REQUIRED" });
      if (typeof missionId !== "string" || !missionId || missionId.length > 64)
        return socket.emit("mission:denied", { code: "INVALID_MISSION_ID" });
      const mission =
        env.DATA_MODE === "demo"
          ? demoStore.missions.find((item) => item.id === missionId)
          : await repositories.missions.get(missionId);
      if (!mission) {
        socket.emit("mission:denied", { code: "MISSION_ACCESS_DENIED" });
        return;
      }
      if (
        env.DATA_MODE === "live" &&
        !(await repositories.missions.userCanAccess(missionId, actor.id, actor.role))
      ) {
        socket.emit("mission:denied", { code: "MISSION_ACCESS_DENIED" });
        return;
      }
      void socket.join(`mission:${missionId}`);
      socket.emit("mission:snapshot", {
        sequence,
        mission,
      });
    }
  });

  if (env.DATA_MODE !== "demo") return;

  const timer = setInterval(() => {
    const mission = demoStore.missions[0];
    if (!mission || mission.status !== "ACTIVE") return;
    sequence += 1;
    const elapsed = sequence;
    io.to(`mission:${mission.id}`).emit("drone:telemetry", {
      sequence,
      missionId: mission.id,
      recordedAt: new Date().toISOString(),
      battery: Math.max(78 - elapsed * 0.035, 6),
      altitude: 84 + Math.sin(elapsed / 8),
      speed: 12.4 + Math.sin(elapsed / 5) * 0.5,
      signal: 92 + Math.sin(elapsed / 11) * 2,
      satellites: 14,
      heading: (47 + elapsed * 0.8) % 360,
      lat: 23.0194 + elapsed * 0.00001,
      lng: 72.5668 + elapsed * 0.000012,
    });
    if (sequence % 10 === 0) {
      io.to(`mission:${mission.id}`).emit("ai:detection", {
        sequence,
        id: "TGT-0842",
        missionId: mission.id,
        label: "Human",
        confidence: 94 + Math.sin(sequence / 10),
        status: "TRACKING",
        box: { x: 0.42, y: 0.38, w: 0.14, h: 0.3 },
        recordedAt: new Date().toISOString(),
      });
    }
    for (const command of demoStore.commands) {
      const commandId = String(command.id);
      if (emittedCommands.has(commandId) || command.missionId !== mission.id) continue;
      emittedCommands.add(commandId);
      Object.assign(command, { status: "SUCCEEDED", completedAt: new Date().toISOString() });
      io.to(`mission:${mission.id}`).emit("command:status", command);
    }
  }, 1_000);
  io.engine.on("close", () => clearInterval(timer));
}
