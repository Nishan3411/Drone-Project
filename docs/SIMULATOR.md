# Application-level drone simulator

Phase 5 uses an **APPLICATION-LEVEL SIMULATOR**. It is not PX4, AirSim, a physical drone, or a physical payload controller.

## Configuration

Set the following in the local `.env` (never commit the real secret):

```env
DATA_MODE=simulator
DRONE_PROVIDER=simulator
SIMULATOR_DEVICE_ID=SIM-DRONE-001
SIMULATOR_DEVICE_SECRET=replace-with-a-dedicated-random-secret-at-least-24-characters
DRONE_HEARTBEAT_TIMEOUT_SECONDS=15
DRONE_DISCONNECT_TIMEOUT_SECONDS=30
DRONE_COMMAND_TIMEOUT_SECONDS=10
TELEMETRY_PERSIST_EVERY=5
```

Set `VITE_DATA_MODE=simulator`, run `npm run db:migrate`, then start the backend and frontend. An authorized mission can be dispatched from Mission Planner. The simulator acknowledges the command, emits authoritative telemetry, reports waypoint/target arrival, and completes the mission. If an authorized and dispatched supply mission exists, it records a **SIMULATED PAYLOAD RELEASE** and immutable delivery evidence.

## Safety and retention

`DATA_MODE=live` requires `DRONE_PROVIDER=live`; the live provider never generates telemetry or successful acknowledgements and returns `DRONE_NOT_CONNECTED`. Device credentials stay backend-only and are separate from human JWTs.

Telemetry is sampled according to `TELEMETRY_PERSIST_EVERY`. Automated raw/aggregate retention deletion is not implemented yet; production deployment must add a scheduled retention policy before high-rate ingestion is enabled.
