import { EventEmitter } from "node:events";
import type {
  DroneCommandName,
  DroneDevice,
  DroneProvider,
  DroneTelemetry,
  ProviderAck,
  ProviderMission,
} from "./drone-provider";
import { validateTelemetry } from "./telemetry-validation";

export class SimulatorDroneProvider extends EventEmitter implements DroneProvider {
  readonly kind = "simulator" as const;
  private connected = false;
  private sequence = 0;
  private telemetry: DroneTelemetry | null = null;
  private mission: ProviderMission | null = null;
  private timer: NodeJS.Timeout | null = null;
  private index = 0;
  private legProgress = 0;
  private paused = false;
  constructor(private readonly tickMs = 500) {
    super();
  }
  initializeSequence(sequence: number) {
    if (this.timer) throw new Error("Cannot change simulator sequence during an active mission");
    this.sequence = Math.max(this.sequence, Math.max(0, Math.trunc(sequence)));
  }
  async connect(device: DroneDevice) {
    this.connected = true;
    this.emit("connected", device);
  }
  async disconnect(device: DroneDevice) {
    this.connected = false;
    this.stopTimer();
    // Keep the loaded mission so it can be explicitly resumed after reconnect.
    if (this.mission) this.paused = true;
    this.emit("disconnected", device);
  }
  async getStatus() {
    return this.connected ? (this.telemetry ? "CONNECTED" : "DEGRADED") : "DISCONNECTED";
  }
  async getTelemetry() {
    return this.telemetry;
  }
  private ack(commandId: string): ProviderAck {
    if (!this.connected)
      throw Object.assign(new Error("Simulator disconnected"), {
        code: "DRONE_NOT_CONNECTED",
        status: 503,
      });
    return { acknowledged: true, commandId, timestamp: new Date().toISOString() };
  }
  /** Mission currently loaded on the simulated drone (flying or paused), if any. */
  get activeMissionId() {
    return this.mission?.id ?? null;
  }
  isBusy() {
    return this.mission !== null;
  }
  async sendCommand(
    d: DroneDevice,
    c: { commandId: string; name: DroneCommandName; missionId?: string },
  ): Promise<ProviderAck> {
    const reject = (error: string): ProviderAck => ({
      acknowledged: false,
      commandId: c.commandId,
      timestamp: new Date().toISOString(),
      error,
    });
    if (!this.mission) return reject("No mission is loaded on the simulator");
    if (c.missionId && c.missionId !== this.mission.id)
      return reject("Command mission does not match the mission on the drone");
    switch (c.name) {
      case "PAUSE_MISSION":
      case "HOVER":
        this.stopTimer();
        this.paused = true;
        return this.ack(c.commandId);
      case "RESUME_MISSION": {
        if (!this.paused) return reject("Mission is not paused");
        const ack = this.ack(c.commandId);
        this.paused = false;
        this.begin(d, { resume: true });
        return ack;
      }
      case "LAND":
      case "RETURN_HOME":
      case "CANCEL_MISSION": {
        const ack = this.ack(c.commandId);
        this.abort(c.name);
        return ack;
      }
      default:
        return reject(`${c.name} is not supported by the simulator; use mission dispatch`);
    }
  }
  async uploadMission(_d: DroneDevice, m: ProviderMission) {
    if (!m.waypoints.length)
      throw Object.assign(new Error("Mission has no waypoints"), {
        code: "MISSION_ROUTE_EMPTY",
        status: 409,
      });
    if (this.mission && this.mission.id !== m.id)
      throw Object.assign(new Error("Drone is already flying another mission"), {
        code: "DRONE_BUSY",
        status: 409,
      });
    if (this.timer)
      throw Object.assign(new Error("Mission is already running on the drone"), {
        code: "DRONE_BUSY",
        status: 409,
      });
    this.mission = m;
    this.index = 0;
    this.legProgress = 0;
    this.paused = false;
    return this.ack(`upload-${m.id}`);
  }
  async startMission(_device: DroneDevice, m: ProviderMission) {
    if (this.mission?.id !== m.id)
      throw Object.assign(new Error("Mission was not uploaded to the drone"), {
        code: "MISSION_NOT_UPLOADED",
        status: 409,
      });
    return this.ack(`start-${m.id}`);
  }
  /** Releases an uploaded mission that never started (e.g. dispatch failed). */
  releaseMission(missionId: string) {
    if (this.mission?.id === missionId && !this.timer) {
      this.mission = null;
      this.paused = false;
    }
  }
  executeUploadedMission(device: DroneDevice) {
    this.begin(device);
  }
  async pauseMission(_d: DroneDevice, m: ProviderMission) {
    const ack = this.ack(`pause-${m.id}`);
    this.stopTimer();
    this.paused = true;
    return ack;
  }
  async resumeMission(d: DroneDevice, m: ProviderMission) {
    const ack = this.ack(`resume-${m.id}`);
    this.paused = false;
    this.begin(d, { resume: true });
    return ack;
  }
  async returnToHome(d: DroneDevice) {
    const ack = this.ack(`rth-${d.deviceId}`);
    this.abort("RETURN_HOME");
    return ack;
  }
  async cancelMission(_d: DroneDevice, m: ProviderMission) {
    const ack = this.ack(`cancel-${m.id}`);
    this.abort("CANCEL_MISSION");
    return ack;
  }
  private stopTimer() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
  private abort(command: DroneCommandName) {
    const missionId = this.mission?.id;
    this.stopTimer();
    this.mission = null;
    this.paused = false;
    if (missionId)
      this.emit("missionAborted", { missionId, command, timestamp: new Date().toISOString() });
  }
  private begin(device: DroneDevice, options: { resume?: boolean } = {}) {
    if (this.timer || !this.mission) return;
    const points = this.mission.waypoints;
    const start = { lat: points[0]!.lat - 0.0002, lng: points[0]!.lng - 0.0002, altitude: 0 };
    if (!options.resume)
      this.emit("missionStarted", {
        missionId: this.mission.id,
        timestamp: new Date().toISOString(),
      });
    this.timer = setInterval(() => {
      if (!this.connected || !this.mission) return;
      const target = points[this.index];
      if (!target) return;
      const previous = this.index === 0 ? start : points[this.index - 1]!;
      this.legProgress = Math.min(1, this.legProgress + 0.2);
      const legProgress = this.legProgress;
      const latitude = previous.lat + (target.lat - previous.lat) * legProgress,
        longitude = previous.lng + (target.lng - previous.lng) * legProgress;
      this.sequence++;
      const next = {
        timestamp: new Date().toISOString(),
        sequence: this.sequence,
        deviceId: device.deviceId,
        missionId: this.mission.id,
        latitude,
        longitude,
        altitude: previous.altitude + (target.altitude - previous.altitude) * legProgress,
        heading: (Math.atan2(target.lng - previous.lng, target.lat - previous.lat) * 180) / Math.PI,
        speed: legProgress < 1 ? 8 : 0,
        battery: Math.max(10, 100 - this.sequence * 0.15),
        flightState:
          legProgress < 1
            ? ("NAVIGATING" as const)
            : target.kind === "TARGET"
              ? ("TARGET_REACHED" as const)
              : ("HOVERING" as const),
        gpsAccuracy: 2.5,
      };
      this.telemetry = validateTelemetry(next, this.telemetry);
      this.emit("telemetry", this.telemetry);
      this.emit("heartbeat", { deviceId: device.deviceId, timestamp: this.telemetry.timestamp });
      if (legProgress === 1) {
        this.emit("waypointReached", {
          missionId: this.mission.id,
          waypointId: target.id,
          sequence: target.sequence,
          timestamp: this.telemetry.timestamp,
        });
        if (target.kind === "TARGET")
          this.emit("targetReached", {
            missionId: this.mission.id,
            waypointId: target.id,
            timestamp: this.telemetry.timestamp,
          });
        this.index++;
        this.legProgress = 0;
        if (this.index >= points.length) {
          const missionId = this.mission.id;
          this.stopTimer();
          this.mission = null;
          this.emit("missionCompleted", {
            missionId,
            timestamp: new Date().toISOString(),
          });
        }
      }
    }, this.tickMs);
  }
}
