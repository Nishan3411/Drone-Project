# SIH1416 acceptance test specification

Date: 10 August 2026

## Acceptance boundary

A pass requires one continuous workflow using genuine browser model inference, authenticated APIs, MySQL persistence, simulator-originated telemetry and acknowledgements, and restart/reconnect recovery. Seeded detection metadata, direct database edits, or separately passing modules are not substitutes.

## Required journey

1. Authenticate approved operator and commander accounts.
2. Upload the local rescue fixture and run the configured YOLO model in the browser.
3. capture and confirm a target location, then verify the person as an operator.
4. Persist the detection and rescue alert.
5. Create the response mission, add three waypoints, and validate the route/geofence.
6. Select and authorize a safe payload as commander.
7. Dispatch through `DRONE_PROVIDER=simulator`.
8. Observe provider-generated telemetry, waypoint/target events, payload acknowledgement, delivery evidence, mission completion, and alert resolution.
9. Restart the backend and observe browser Socket.IO disconnect/reconnect.
10. Assert that MySQL restores the same state and that commands/evidence were not duplicated.

## Automated evidence

| Area                                          | Evidence                                             | Status                  |
| --------------------------------------------- | ---------------------------------------------------- | ----------------------- |
| Full continuous workflow, three runs          | `tests/acceptance/sih-full-rescue-workflow.spec.ts`  | PASS, 3/3               |
| Genuine local person inference                | `tests/e2e/ai-real-inference.spec.ts`                | PASS                    |
| Model failure is not reported as no detection | `tests/e2e/ai-real-inference.spec.ts`                | PASS                    |
| Focused rescue workflow                       | `tests/e2e/rescue-workflow.spec.ts`                  | PASS                    |
| Unit/API behavior                             | `server/tests`                                       | PASS, 64/64 total suite |
| MySQL repository persistence                  | `server/integration-tests/mysql-persistence.test.ts` | PASS, 5/5               |
| Simulator disconnect and explicit recovery    | `server/tests/drone-provider.test.ts`                | PASS                    |
| Command acknowledgement timeout               | `server/tests/drone-provider.test.ts`                | PASS                    |
| Demo reset repeatability                      | `server/tests/demo-reset.test.ts`                    | PASS, three resets      |

The continuous runs use unique persisted records because the simulator is a live/MySQL mode and the protected demo reset is intentionally unavailable outside demo mode. Demo reset repeatability is verified separately.

## Safety rules

- Simulator reconnect must not silently resume a mission; resumption requires an explicit action.
- Missing acknowledgement must become `DRONE_COMMAND_TIMEOUT`, never success.
- Backend restart must restore state without database manipulation or reseeding.
- Stale/replayed telemetry must be rejected by sequence validation.
- Operators may verify and plan; only commanders may authorize/dispatch; administrators cannot operate missions.

## Not covered by SIH prototype acceptance

Physical aircraft/payload control, aviation clearance, a field accuracy benchmark, external email deliverability, production TLS/monitoring/backups, and a controlled database-outage/recovery drill require separate deployment acceptance.
