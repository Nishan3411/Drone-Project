import type { Pool } from "mysql2/promise";

export interface TelemetrySample {
  missionId: string;
  droneId: string;
  recordedAt: string;
  lat: number;
  lng: number;
  altitude: number;
  speed: number;
  battery: number;
  signal?: number;
  satellites?: number;
}

export class MySqlTelemetryRepository {
  constructor(private readonly pool: Pool) {}
  async insert(sample: TelemetrySample) {
    await this.pool.execute(
      "INSERT INTO telemetry (mission_id,drone_id,recorded_at,latitude,longitude,altitude_m,speed_mps,battery_pct,signal_pct,satellites) VALUES (?,?,?,?,?,?,?,?,?,?)",
      [
        sample.missionId,
        sample.droneId,
        sample.recordedAt,
        sample.lat,
        sample.lng,
        sample.altitude,
        sample.speed,
        sample.battery,
        sample.signal ?? null,
        sample.satellites ?? null,
      ],
    );
  }
}
