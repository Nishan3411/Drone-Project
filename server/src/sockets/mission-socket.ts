import type { Server } from "socket.io";
import { demoStore } from "../store/demo-store";

let sequence = 0;
const emittedCommands = new Set<string>();

export function registerMissionSocket(io: Server) {
  io.on("connection", (socket) => {
    socket.emit("connection:status", { status: "CONNECTED", serverTime: new Date().toISOString() });
    socket.on("mission:join", (missionId: string) => {
      if (!demoStore.missions.some((mission) => mission.id === missionId)) return;
      void socket.join(`mission:${missionId}`);
      socket.emit("mission:snapshot", {
        sequence,
        mission: demoStore.missions.find((mission) => mission.id === missionId),
      });
    });
  });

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
