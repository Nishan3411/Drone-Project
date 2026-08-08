# AegisDrone AI — SIH Demo Runbook

## Local startup

1. Copy `.env.example` to `.env` and keep `DATA_MODE=demo`.
2. Optional persistence: run `docker compose up -d mysql`, `npm run db:migrate`, then `npm run db:seed`.
3. Start the API with `npm run dev:server`.
4. Start the frontend with `npm run dev`.
5. Demo login credentials are `commander@aegis.local` / `AegisDemo!2026`.

## Evaluator story

1. Open Mission Dashboard and point out the explicit **Demo Mode — Simulated Data** indicator.
2. Show telemetry, GPS movement, AI tracking, the tactical route, and cloud-loss resilience.
3. Open Live Detection and select `TGT-0842` to explain confidence and track continuity.
4. Open Payload Control. Emphasize that AI only recommends; it cannot authorize release.
5. Review location, geofence, weather, and ground-clearance evidence, then demonstrate operator confirmation.
6. Show the resulting immutable mission event/command status and mission analytics.
7. Use **Reset scenario** in the bottom bar before another evaluator run.

## Safety rules

- Never represent demo telemetry as physical drone telemetry.
- Payload release requires server authorization, an expiry window, operator identity, and an idempotency key.
- Manual override, RTH, abort, emergency stop, and payload release require confirmation.
- If the API, socket, camera, GPS, AI, or payload module is unavailable, demonstrate the degraded state rather than claiming connectivity.

## Live integration boundaries

- AI devices send validated detections to `POST /api/integrations/ai/detections`.
- flight/edge gateways send telemetry to `POST /api/integrations/telemetry`.
- web clients join `mission:<id>` Socket.IO rooms for sequenced telemetry, detections, and command acknowledgements.
- camera video should use WebRTC/HLS; Socket.IO carries overlay metadata only.
