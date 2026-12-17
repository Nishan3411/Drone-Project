import { describe, expect, it, vi } from "vitest";
import { DemoDroneProvider, LiveDroneProvider } from "../src/services/drone-provider";
import { SimulatorDroneProvider } from "../src/services/simulator-drone-provider";
import { authenticateDevice } from "../src/services/device-auth";
import { validateTelemetry } from "../src/services/telemetry-validation";
import { LivePayloadProvider, SimulatorPayloadProvider } from "../src/services/payload-provider";
import { withCommandTimeout } from "../src/services/drone-runtime";

const device = { id: "SIM-DRONE-001", deviceId: "SIM-DRONE-001", provider: "simulator" as const };
const mission = {
  id: "M-1",
  waypoints: [{ id: "W-1", sequence: 1, lat: 22.2954, lng: 73.3604, altitude: 20, kind: "TARGET" }],
};
describe("drone providers", () => {
  it("keeps demo deterministic and refuses unavailable live hardware", async () => {
    const demo = new DemoDroneProvider();
    expect((await demo.sendCommand(device, { commandId: "c1", name: "HOVER" })).acknowledged).toBe(
      true,
    );
    await expect(
      new LiveDroneProvider().sendCommand(device, { commandId: "c2", name: "HOVER" }),
    ).rejects.toMatchObject({ code: "DRONE_NOT_CONNECTED" });
  });
  it("executes an application simulator mission from provider telemetry", async () => {
    vi.useFakeTimers();
    const simulator = new SimulatorDroneProvider(100);
    const telemetry = vi.fn(),
      reached = vi.fn(),
      completed = vi.fn();
    simulator.on("telemetry", telemetry);
    simulator.on("waypointReached", reached);
    simulator.on("missionCompleted", completed);
    await simulator.connect(device);
    await simulator.uploadMission(device, mission);
    expect((await simulator.startMission(device, mission)).acknowledged).toBe(true);
    simulator.executeUploadedMission(device);
    await vi.advanceTimersByTimeAsync(600);
    expect(telemetry).toHaveBeenCalled();
    expect(reached).toHaveBeenCalledWith(expect.objectContaining({ waypointId: "W-1" }));
    expect(completed).toHaveBeenCalled();
    vi.useRealTimers();
  });
  it("stops telemetry on disconnect and requires an explicit resume after reconnect", async () => {
    vi.useFakeTimers();
    const simulator = new SimulatorDroneProvider(100);
    const telemetry = vi.fn();
    simulator.on("telemetry", telemetry);
    await simulator.connect(device);
    await simulator.uploadMission(device, mission);
    await simulator.startMission(device, mission);
    simulator.executeUploadedMission(device);
    await vi.advanceTimersByTimeAsync(250);
    expect(telemetry).toHaveBeenCalled();

    await simulator.disconnect(device);
    const disconnectedCount = telemetry.mock.calls.length;
    await vi.advanceTimersByTimeAsync(500);
    expect(telemetry).toHaveBeenCalledTimes(disconnectedCount);
    expect(await simulator.getStatus()).toBe("DISCONNECTED");

    await simulator.connect(device);
    await vi.advanceTimersByTimeAsync(500);
    expect(telemetry).toHaveBeenCalledTimes(disconnectedCount);
    await simulator.resumeMission(device, mission);
    await vi.advanceTimersByTimeAsync(150);
    expect(telemetry.mock.calls.length).toBeGreaterThan(disconnectedCount);
    await simulator.disconnect(device);
    vi.useRealTimers();
  });

  it("fails a suppressed provider acknowledgement with a timeout", async () => {
    vi.useFakeTimers();
    const pending = new Promise<never>(() => undefined);
    const result = withCommandTimeout(pending, 250);
    const expectation = expect(result).rejects.toMatchObject({ code: "DRONE_COMMAND_TIMEOUT" });
    await vi.advanceTimersByTimeAsync(251);
    await expectation;
    vi.useRealTimers();
  });
  it("authenticates a dedicated device secret", () => {
    expect(
      authenticateDevice(
        { deviceId: device.deviceId, secret: "secret-123" },
        { deviceId: device.deviceId, secret: "secret-123" },
      ),
    ).toBe(true);
    expect(
      authenticateDevice(
        { deviceId: device.deviceId, secret: "wrong" },
        { deviceId: device.deviceId, secret: "secret-123" },
      ),
    ).toBe(false);
  });
  it("labels simulator payload acknowledgements and refuses physical release", async () => {
    const input = { commandId: "c3", missionId: "M-1", supplyMissionId: "S-1" };
    await expect(new SimulatorPayloadProvider().release(input)).resolves.toMatchObject({
      acknowledged: true,
      simulated: true,
    });
    await expect(new LivePayloadProvider().release(input)).rejects.toMatchObject({
      code: "LIVE_OPERATION_UNAVAILABLE",
    });
  });
});
describe("telemetry validation", () => {
  const valid = {
    timestamp: new Date().toISOString(),
    sequence: 100,
    deviceId: device.deviceId,
    missionId: "M-1",
    latitude: 22.2,
    longitude: 73.3,
    altitude: 20,
    heading: 90,
    speed: 8,
    battery: 84,
    flightState: "NAVIGATING" as const,
    gpsAccuracy: 3,
  };
  it("accepts valid packets and rejects invalid coordinates", () => {
    expect(validateTelemetry(valid).sequence).toBe(100);
    expect(() => validateTelemetry({ ...valid, latitude: 100 })).toThrow();
  });
  it("rejects duplicates, replay and impossible jumps", () => {
    expect(() => validateTelemetry({ ...valid, sequence: 100 }, valid)).toThrowError(
      "Duplicate or replayed telemetry",
    );
    expect(() => validateTelemetry({ ...valid, sequence: 99 }, valid)).toThrowError(
      "Duplicate or replayed telemetry",
    );
    expect(() =>
      validateTelemetry(
        {
          ...valid,
          sequence: 101,
          timestamp: new Date(Date.now() + 1000).toISOString(),
          latitude: 23.2,
        },
        valid,
      ),
    ).toThrowError("Impossible position jump");
  });

  it("refuses to load a second mission while one is on the drone", async () => {
    const simulator = new SimulatorDroneProvider(100);
    await simulator.connect(device);
    await simulator.uploadMission(device, mission);
    await expect(simulator.uploadMission(device, { ...mission, id: "M-2" })).rejects.toMatchObject({
      code: "DRONE_BUSY",
    });
  });
  it("actually stops the flight on RETURN_HOME and reports the abort", async () => {
    vi.useFakeTimers();
    const simulator = new SimulatorDroneProvider(100);
    const telemetry = vi.fn();
    const aborted = vi.fn();
    simulator.on("telemetry", telemetry);
    simulator.on("missionAborted", aborted);
    await simulator.connect(device);
    await simulator.uploadMission(device, mission);
    await simulator.startMission(device, mission);
    simulator.executeUploadedMission(device);
    await vi.advanceTimersByTimeAsync(150);
    const ack = await simulator.sendCommand(device, {
      commandId: "c-rth",
      name: "RETURN_HOME",
      missionId: "M-1",
    });
    expect(ack.acknowledged).toBe(true);
    expect(aborted).toHaveBeenCalledWith(
      expect.objectContaining({ missionId: "M-1", command: "RETURN_HOME" }),
    );
    const count = telemetry.mock.calls.length;
    await vi.advanceTimersByTimeAsync(500);
    expect(telemetry).toHaveBeenCalledTimes(count);
    expect(simulator.isBusy()).toBe(false);
    vi.useRealTimers();
  });
  it("rejects commands for another mission or that the simulator cannot perform", async () => {
    const simulator = new SimulatorDroneProvider(100);
    await simulator.connect(device);
    await simulator.uploadMission(device, mission);
    expect(
      (await simulator.sendCommand(device, { commandId: "c1", name: "LAND", missionId: "M-9" }))
        .acknowledged,
    ).toBe(false);
    expect(
      (await simulator.sendCommand(device, { commandId: "c2", name: "GOTO", missionId: "M-1" }))
        .acknowledged,
    ).toBe(false);
  });
});
