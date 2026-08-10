import { EventEmitter } from "node:events";
import type {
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
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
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
  async sendCommand(_d: DroneDevice, c: { commandId: string }) {
    return this.ack(c.commandId);
  }
  async uploadMission(_d: DroneDevice, m: ProviderMission) {
    if (!m.waypoints.length)
      throw Object.assign(new Error("Mission has no waypoints"), {
        code: "MISSION_ROUTE_EMPTY",
        status: 409,
      });
    this.mission = m;
    this.index = 0;
    return this.ack(`upload-${m.id}`);
  }
  async startMission(device: DroneDevice, m: ProviderMission) {
    this.mission = m;
    return this.ack(`start-${m.id}`);
  }
  executeUploadedMission(device: DroneDevice) {
    this.begin(device);
  }
  async pauseMission(_d: DroneDevice, m: ProviderMission) {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    return this.ack(`pause-${m.id}`);
  }
  async resumeMission(d: DroneDevice, m: ProviderMission) {
    const ack = this.ack(`resume-${m.id}`);
    this.begin(d);
    return ack;
  }
  async returnToHome(d: DroneDevice) {
    return this.ack(`rth-${d.deviceId}`);
  }
  async cancelMission(_d: DroneDevice, m: ProviderMission) {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    return this.ack(`cancel-${m.id}`);
  }
  private begin(device: DroneDevice) {
    if (this.timer || !this.mission) return;
    const points = this.mission.waypoints;
    let legProgress = 0;
    const start = { lat: points[0]!.lat - 0.0002, lng: points[0]!.lng - 0.0002, altitude: 0 };
    this.emit("missionStarted", {
      missionId: this.mission.id,
      timestamp: new Date().toISOString(),
    });
    this.timer = setInterval(() => {
      if (!this.connected || !this.mission) return;
      const target = points[this.index];
      if (!target) return;
      const previous = this.index === 0 ? start : points[this.index - 1]!;
      legProgress = Math.min(1, legProgress + 0.2);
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
        legProgress = 0;
        if (this.index >= points.length) {
          clearInterval(this.timer!);
          this.timer = null;
          this.emit("missionCompleted", {
            missionId: this.mission.id,
            timestamp: new Date().toISOString(),
          });
        }
      }
    }, this.tickMs);
  }
}
