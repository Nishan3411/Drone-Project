export const FLIGHT_STATES = [
  "DISCONNECTED",
  "CONNECTED",
  "ARMED",
  "TAKEOFF",
  "HOVERING",
  "NAVIGATING",
  "TARGET_REACHED",
  "RETURNING",
  "LANDED",
  "ERROR",
] as const;
export type FlightState = (typeof FLIGHT_STATES)[number];
export type DroneCommandName =
  | "TAKEOFF"
  | "LAND"
  | "HOVER"
  | "GOTO"
  | "START_MISSION"
  | "PAUSE_MISSION"
  | "RESUME_MISSION"
  | "RETURN_HOME"
  | "CANCEL_MISSION";
export interface DroneDevice {
  id: string;
  deviceId: string;
  provider: "demo" | "simulator" | "live";
}
export interface DroneTelemetry {
  timestamp: string;
  sequence: number;
  deviceId: string;
  missionId: string;
  latitude: number;
  longitude: number;
  altitude: number;
  heading: number;
  speed: number;
  battery: number;
  flightState: FlightState;
  gpsAccuracy: number;
}
export interface ProviderAck {
  acknowledged: boolean;
  commandId: string;
  timestamp: string;
  error?: string;
}
export interface ProviderMission {
  id: string;
  waypoints: Array<{
    id: string;
    sequence: number;
    lat: number;
    lng: number;
    altitude: number;
    kind: string;
  }>;
}
export interface DroneProvider {
  readonly kind: "demo" | "simulator" | "live";
  connect(device: DroneDevice): Promise<void>;
  disconnect(device: DroneDevice): Promise<void>;
  getStatus(device: DroneDevice): Promise<string>;
  getTelemetry(device: DroneDevice): Promise<DroneTelemetry | null>;
  sendCommand(
    device: DroneDevice,
    command: { commandId: string; name: DroneCommandName; missionId?: string; payload?: unknown },
  ): Promise<ProviderAck>;
  uploadMission(device: DroneDevice, mission: ProviderMission): Promise<ProviderAck>;
  startMission(device: DroneDevice, mission: ProviderMission): Promise<ProviderAck>;
  pauseMission(device: DroneDevice, mission: ProviderMission): Promise<ProviderAck>;
  resumeMission(device: DroneDevice, mission: ProviderMission): Promise<ProviderAck>;
  returnToHome(device: DroneDevice): Promise<ProviderAck>;
  cancelMission(device: DroneDevice, mission: ProviderMission): Promise<ProviderAck>;
}

export class DroneProviderError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 503,
  ) {
    super(message);
  }
}

export class LiveDroneProvider implements DroneProvider {
  readonly kind = "live" as const;
  private unavailable(): never {
    throw new DroneProviderError("DRONE_NOT_CONNECTED", "No physical drone provider is connected.");
  }
  async connect(): Promise<void> {
    this.unavailable();
  }
  async disconnect(): Promise<void> {}
  async getStatus() {
    return "DISCONNECTED";
  }
  async getTelemetry() {
    return null;
  }
  async sendCommand(
    _device: DroneDevice,
    _command: { commandId: string; name: DroneCommandName; missionId?: string; payload?: unknown },
  ): Promise<ProviderAck> {
    return this.unavailable();
  }
  async uploadMission(_device: DroneDevice, _mission: ProviderMission): Promise<ProviderAck> {
    return this.unavailable();
  }
  async startMission(_device: DroneDevice, _mission: ProviderMission): Promise<ProviderAck> {
    return this.unavailable();
  }
  async pauseMission(_device: DroneDevice, _mission: ProviderMission): Promise<ProviderAck> {
    return this.unavailable();
  }
  async resumeMission(_device: DroneDevice, _mission: ProviderMission): Promise<ProviderAck> {
    return this.unavailable();
  }
  async returnToHome(_device: DroneDevice): Promise<ProviderAck> {
    return this.unavailable();
  }
  async cancelMission(_device: DroneDevice, _mission: ProviderMission): Promise<ProviderAck> {
    return this.unavailable();
  }
}

export class DemoDroneProvider implements DroneProvider {
  readonly kind = "demo" as const;
  private ack(commandId: string): ProviderAck {
    return { acknowledged: true, commandId, timestamp: new Date().toISOString() };
  }
  async connect() {}
  async disconnect() {}
  async getStatus() {
    return "CONNECTED";
  }
  async getTelemetry() {
    return null;
  }
  async sendCommand(
    _d: DroneDevice,
    c: { commandId: string; name: DroneCommandName; missionId?: string; payload?: unknown },
  ) {
    return this.ack(c.commandId);
  }
  async uploadMission(_d: DroneDevice, m: ProviderMission) {
    return this.ack(`demo-upload-${m.id}`);
  }
  async startMission(_d: DroneDevice, m: ProviderMission) {
    return this.ack(`demo-start-${m.id}`);
  }
  async pauseMission(_d: DroneDevice, m: ProviderMission) {
    return this.ack(`demo-pause-${m.id}`);
  }
  async resumeMission(_d: DroneDevice, m: ProviderMission) {
    return this.ack(`demo-resume-${m.id}`);
  }
  async returnToHome(d: DroneDevice) {
    return this.ack(`demo-rth-${d.deviceId}`);
  }
  async cancelMission(_d: DroneDevice, m: ProviderMission) {
    return this.ack(`demo-cancel-${m.id}`);
  }
}
