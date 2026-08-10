export interface PayloadRelease {
  commandId: string;
  missionId: string;
  supplyMissionId: string;
}
export interface PayloadProvider {
  readonly kind: "demo" | "simulator" | "live";
  release(
    input: PayloadRelease,
  ): Promise<{ acknowledged: boolean; simulated: boolean; timestamp: string }>;
}
export class DemoPayloadProvider implements PayloadProvider {
  readonly kind = "demo" as const;
  async release(_input: PayloadRelease) {
    return { acknowledged: true, simulated: true, timestamp: new Date().toISOString() };
  }
}
export class SimulatorPayloadProvider implements PayloadProvider {
  readonly kind = "simulator" as const;
  async release(_input: PayloadRelease) {
    return { acknowledged: true, simulated: true, timestamp: new Date().toISOString() };
  }
}
export class LivePayloadProvider implements PayloadProvider {
  readonly kind = "live" as const;
  async release(_input: PayloadRelease): Promise<never> {
    throw Object.assign(new Error("No physical payload controller is connected."), {
      code: "LIVE_OPERATION_UNAVAILABLE",
      status: 503,
    });
  }
}
