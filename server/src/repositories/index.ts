import { db } from "../db/mysql";
import { MySqlMissionRepository } from "./mission-repository";
import { MySqlTelemetryRepository } from "./telemetry-repository";

export const repositories = {
  missions: new MySqlMissionRepository(db),
  telemetry: new MySqlTelemetryRepository(db),
};
