import { db } from "../db/mysql";
import { MySqlMissionRepository } from "./mission-repository";
import { MySqlTelemetryRepository } from "./telemetry-repository";
import { MySqlRescueWorkflowRepository } from "./rescue-workflow-repository";
import { MySqlAuthRepository } from "./auth-repository";
import { MySqlDroneRepository } from "./drone-repository";

export const repositories = {
  missions: new MySqlMissionRepository(db),
  telemetry: new MySqlTelemetryRepository(db),
  rescueWorkflow: new MySqlRescueWorkflowRepository(db),
  auth: new MySqlAuthRepository(db),
  drones: new MySqlDroneRepository(db),
};
