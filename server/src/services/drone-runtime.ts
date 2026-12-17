import type { Server } from "socket.io";
import { env } from "../config/env";
import { repositories } from "../repositories";
import {
  DemoDroneProvider,
  LiveDroneProvider,
  type DroneCommandName,
  type DroneDevice,
  type DroneProvider,
  type ProviderMission,
} from "./drone-provider";
import { SimulatorDroneProvider } from "./simulator-drone-provider";
import { SimulatorPayloadProvider } from "./payload-provider";

const device: DroneDevice = {
  id: env.SIMULATOR_DEVICE_ID,
  deviceId: env.SIMULATOR_DEVICE_ID,
  provider: env.DRONE_PROVIDER,
};
const provider: DroneProvider =
  env.DRONE_PROVIDER === "simulator"
    ? new SimulatorDroneProvider()
    : env.DRONE_PROVIDER === "demo"
      ? new DemoDroneProvider()
      : new LiveDroneProvider();
let io: Server | undefined;
let initialized = false;
let heartbeatTimer: NodeJS.Timeout | undefined;
let accepted = 0;
const missionCommands = new Map<string, string>();
const payloadProvider = new SimulatorPayloadProvider();
let dispatchInFlight: string | null = null;

/** Wraps an async event handler so a thrown error is logged instead of crashing the process. */
function guarded<A extends unknown[]>(name: string, handler: (...args: A) => Promise<void> | void) {
  return (...args: A) => {
    Promise.resolve()
      .then(() => handler(...args))
      .catch((error: unknown) => console.error(`Drone runtime handler "${name}" failed`, error));
  };
}
export async function withCommandTimeout<T>(
  operation: Promise<T>,
  timeoutMs = env.DRONE_COMMAND_TIMEOUT_SECONDS * 1000,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () =>
            reject(
              Object.assign(new Error("Drone command acknowledgement timed out"), {
                code: "DRONE_COMMAND_TIMEOUT",
                status: 504,
              }),
            ),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function missionPayload(missionId: string): Promise<ProviderMission> {
  const mission = await repositories.missions.get(missionId);
  if (!mission)
    throw Object.assign(new Error("Mission not found"), { status: 404, code: "MISSION_NOT_FOUND" });
  if (mission.status !== "AUTHORIZED")
    throw Object.assign(new Error("Mission must be authorized"), {
      status: 409,
      code: "MISSION_NOT_AUTHORIZED",
    });
  if ((mission as unknown as { routeValidationStatus?: string }).routeValidationStatus !== "VALID")
    throw Object.assign(new Error("Route must be valid"), {
      status: 409,
      code: "ROUTE_NOT_VALIDATED",
    });
  const rows = (await repositories.missions.listWaypoints(missionId)) as unknown as Array<
    Record<string, unknown>
  >;
  return {
    id: missionId,
    waypoints: rows.map((w, i) => ({
      id: String(w.id),
      sequence: Number(w.sequence ?? w.sequenceNo ?? i + 1),
      lat: Number(w.lat ?? w.latitude),
      lng: Number(w.lng ?? w.longitude),
      altitude: Number(w.altitude ?? w.altitudeM),
      kind: String(w.kind ?? w.action),
    })),
  };
}

export async function initializeDroneRuntime(server: Server) {
  if (initialized) return;
  initialized = true;
  io = server;
  if (provider.kind === "simulator") {
    const persistedDevice = await repositories.drones.ensureSimulator(device.deviceId);
    const sim = provider as SimulatorDroneProvider;
    sim.initializeSequence(Number(persistedDevice?.lastSequence ?? 0));
    sim.on(
      "connected",
      guarded("connected", async () => {
        await repositories.drones.connection(device.deviceId, "DEGRADED");
      }),
    );
    sim.on(
      "disconnected",
      guarded("disconnected", async () => {
        await repositories.drones.connection(device.deviceId, "DISCONNECTED");
        io?.emit("DRONE_DISCONNECTED", { deviceId: device.deviceId });
        for (const mission of await repositories.missions.activeForDrone(device.id)) {
          await repositories.missions.providerTransition(
            String(mission.id),
            "FAILED",
            "DRONE_MISSION_FAILED",
            { reason: "Simulator disconnected; operator review required before retry" },
          );
          sim.releaseMission(String(mission.id));
          io?.to(`mission:${mission.id}`).emit("DRONE_MISSION_FAILED", {
            missionId: mission.id,
            reason: "DRONE_DISCONNECTED",
          });
        }
      }),
    );
    sim.on(
      "missionAborted",
      guarded("missionAborted", async (e: { missionId: string; command: string }) => {
        await repositories.missions.providerTransition(
          e.missionId,
          "FAILED",
          "DRONE_MISSION_ABORTED",
          {
            ...e,
            reason: `Operator command ${e.command} ended the mission`,
          },
        );
        const commandId = missionCommands.get(e.missionId);
        if (commandId) {
          await repositories.drones.commandStatus(commandId, "FAILED", `Aborted by ${e.command}`);
          missionCommands.delete(e.missionId);
        }
        io?.to(`mission:${e.missionId}`).emit("DRONE_MISSION_FAILED", {
          missionId: e.missionId,
          reason: e.command,
        });
      }),
    );
    sim.on("telemetry", async (t) => {
      try {
        accepted++;
        const firstPacket = accepted === 1;
        const state = await repositories.drones.acceptTelemetry(
          t,
          accepted % env.TELEMETRY_PERSIST_EVERY === 0,
        );
        io?.to(`mission:${t.missionId}`).emit("DRONE_TELEMETRY", {
          ...t,
          sequenceGap: state.gap,
          provider: "simulator",
        });
        if (firstPacket)
          io?.emit("DRONE_CONNECTED", { deviceId: device.deviceId, provider: "simulator" });
        io?.to(`mission:${t.missionId}`).emit("drone:telemetry", {
          ...t,
          recordedAt: t.timestamp,
          lat: t.latitude,
          lng: t.longitude,
        });
      } catch (error) {
        console.error("Simulator telemetry rejected", error);
      }
    });
    sim.on("heartbeat", (e) => io?.emit("DRONE_HEARTBEAT", e));
    sim.on(
      "missionStarted",
      guarded("missionStarted", async (e: { missionId: string; timestamp: string }) => {
        await repositories.missions.providerTransition(
          e.missionId,
          "IN_PROGRESS",
          "DRONE_MISSION_STARTED",
          e,
        );
        io?.emit("DRONE_MISSION_STARTED", e);
      }),
    );
    sim.on(
      "waypointReached",
      guarded("waypointReached", async (e: { missionId: string; waypointId: string }) => {
        await repositories.missions.markWaypointReached(e.missionId, e.waypointId);
        await repositories.missions.appendEvent(e.missionId, "WAYPOINT_REACHED", e);
        io?.to(`mission:${e.missionId}`).emit("WAYPOINT_REACHED", e);
      }),
    );
    sim.on(
      "targetReached",
      guarded("targetReached", async (e: { missionId: string; waypointId: string }) => {
        await repositories.missions.appendEvent(e.missionId, "TARGET_REACHED", e);
        io?.to(`mission:${e.missionId}`).emit("TARGET_REACHED", e);
        const supply = await repositories.rescueWorkflow.findDispatchableSupplyMission(e.missionId);
        if (supply) {
          const commandId = await repositories.drones.createCommand({
            deviceId: device.deviceId,
            missionId: e.missionId,
            requestedBy: String(supply.createdBy),
            command: "SIMULATED_PAYLOAD_RELEASE",
            payload: { supplyMissionId: supply.id },
          });
          await repositories.drones.commandStatus(commandId, "SENT");
          io?.to(`mission:${e.missionId}`).emit("PAYLOAD_RELEASE_REQUESTED", {
            missionId: e.missionId,
            supplyMissionId: supply.id,
            simulated: true,
          });
          const payloadAck = await payloadProvider.release({
            commandId,
            missionId: e.missionId,
            supplyMissionId: String(supply.id),
          });
          if (!payloadAck.acknowledged)
            throw Object.assign(new Error("Payload simulator did not acknowledge release"), {
              code: "PAYLOAD_ACKNOWLEDGEMENT_FAILED",
            });
          await repositories.drones.commandStatus(commandId, "ACKNOWLEDGED");
          await repositories.rescueWorkflow.transitionSupplyMission(
            String(supply.id),
            "DELIVERED",
            String(supply.createdBy),
            { commandId },
          );
          io?.to(`mission:${e.missionId}`).emit("PAYLOAD_RELEASED", {
            missionId: e.missionId,
            supplyMissionId: supply.id,
            commandId,
            simulated: true,
            label: "SIMULATED PAYLOAD RELEASE",
          });
        }
      }),
    );
    sim.on(
      "missionCompleted",
      guarded("missionCompleted", async (e: { missionId: string; timestamp: string }) => {
        await repositories.missions.providerTransition(
          e.missionId,
          "COMPLETED",
          "DRONE_MISSION_COMPLETED",
          e,
        );
        const commandId = missionCommands.get(e.missionId);
        if (commandId) {
          await repositories.drones.commandStatus(commandId, "COMPLETED");
          missionCommands.delete(e.missionId);
        }
        io?.to(`mission:${e.missionId}`).emit("DRONE_MISSION_COMPLETED", e);
      }),
    );
    await provider.connect(device);
  }
  heartbeatTimer = setInterval(
    guarded("heartbeat", async () => {
      if (provider.kind !== "simulator") return;
      const state = await repositories.drones.get(device.deviceId);
      if (!state?.lastHeartbeat) return;
      const age = (Date.now() - new Date(String(state.lastHeartbeat)).getTime()) / 1000;
      const status =
        age >= env.DRONE_DISCONNECT_TIMEOUT_SECONDS
          ? "DISCONNECTED"
          : age >= env.DRONE_HEARTBEAT_TIMEOUT_SECONDS
            ? "STALE"
            : "CONNECTED";
      if (status !== state.connectionStatus) {
        await repositories.drones.connection(device.deviceId, status);
        io?.emit(status === "DISCONNECTED" ? "DRONE_DISCONNECTED" : "DRONE_HEARTBEAT", {
          deviceId: device.deviceId,
          status,
        });
      }
    }),
    1000,
  );
  heartbeatTimer.unref();
}

export async function dispatchToDrone(missionId: string, actorId: string) {
  if (provider.kind === "live")
    throw Object.assign(new Error("No physical drone provider is connected."), {
      status: 503,
      code: "DRONE_NOT_CONNECTED",
    });
  if (provider.kind !== "simulator")
    throw Object.assign(new Error("Simulator provider is not selected."), {
      status: 409,
      code: "SIMULATOR_NOT_SELECTED",
    });
  const sim = provider as SimulatorDroneProvider;
  if (
    dispatchInFlight ||
    sim.isBusy() ||
    (await repositories.missions.activeForDrone(device.id)).length
  )
    throw Object.assign(new Error("The drone is already assigned to an active mission."), {
      status: 409,
      code: "DRONE_BUSY",
    });
  dispatchInFlight = missionId;
  try {
    return await dispatchClaimed(missionId, actorId, sim);
  } finally {
    dispatchInFlight = null;
  }
}

async function dispatchClaimed(missionId: string, actorId: string, sim: SimulatorDroneProvider) {
  const mission = await missionPayload(missionId);
  await repositories.missions.assignDrone(missionId, device.id);
  const commandId = await repositories.drones.createCommand({
    deviceId: device.deviceId,
    missionId,
    requestedBy: actorId,
    command: "START_MISSION",
    payload: { waypointCount: mission.waypoints.length },
  });
  await repositories.drones.commandStatus(commandId, "SENT");
  io?.to(`mission:${missionId}`).emit("DRONE_COMMAND_SENT", { commandId, missionId });
  try {
    await withCommandTimeout(provider.uploadMission(device, mission));
    const ack = await withCommandTimeout(provider.startMission(device, mission));
    if (!ack.acknowledged) throw new Error(ack.error ?? "Simulator rejected command");
    await repositories.drones.commandStatus(commandId, "ACKNOWLEDGED");
    missionCommands.set(missionId, commandId);
    await repositories.missions.providerTransition(missionId, "DISPATCHED", "MISSION_DISPATCHED", {
      deviceId: device.deviceId,
      commandId,
    });
    sim.executeUploadedMission(device);
    io?.to(`mission:${missionId}`).emit("DRONE_COMMAND_ACKNOWLEDGED", { commandId, missionId });
    return {
      mission: await repositories.missions.get(missionId),
      command: await repositories.drones.getCommand(commandId),
    };
  } catch (error) {
    sim.releaseMission(missionId);
    const timedOut = (error as { code?: string }).code === "DRONE_COMMAND_TIMEOUT";
    await repositories.drones.commandStatus(
      commandId,
      timedOut ? "TIMEOUT" : "FAILED",
      error instanceof Error ? error.message : "Provider failure",
    );
    io?.emit(timedOut ? "DRONE_COMMAND_TIMEOUT" : "DRONE_COMMAND_FAILED", { commandId, missionId });
    throw error;
  }
}
export async function sendDroneCommand(input: {
  missionId: string;
  actorId: string;
  command: DroneCommandName;
}) {
  if (provider.kind === "simulator") {
    const mission = await repositories.missions.get(input.missionId);
    const status = String((mission as { status?: string } | null)?.status ?? "");
    if (!mission || !["DISPATCHED", "IN_PROGRESS"].includes(status))
      throw Object.assign(
        new Error("Commands can only be sent to a dispatched or in-progress mission."),
        {
          status: 409,
          code: "MISSION_NOT_ACTIVE",
        },
      );
    if ((provider as SimulatorDroneProvider).activeMissionId !== input.missionId)
      throw Object.assign(new Error("This mission is not the one flying on the drone."), {
        status: 409,
        code: "MISSION_NOT_ON_DRONE",
      });
  }
  const id = await repositories.drones.createCommand({
    deviceId: device.deviceId,
    missionId: input.missionId,
    requestedBy: input.actorId,
    command: input.command,
  });
  await repositories.drones.commandStatus(id, "SENT");
  try {
    const ack = await withCommandTimeout(
      provider.sendCommand(device, {
        commandId: id,
        name: input.command,
        missionId: input.missionId,
      }),
    );
    await repositories.drones.commandStatus(
      id,
      ack.acknowledged ? "ACKNOWLEDGED" : "FAILED",
      ack.error,
    );
    return repositories.drones.getCommand(id);
  } catch (e) {
    await repositories.drones.commandStatus(
      id,
      (e as { code?: string }).code === "DRONE_COMMAND_TIMEOUT" ? "TIMEOUT" : "FAILED",
      e instanceof Error ? e.message : "Provider error",
    );
    throw e;
  }
}
export const droneRuntime = {
  provider,
  device,
  status: () => provider.getStatus(device),
  telemetry: () => provider.getTelemetry(device),
};
