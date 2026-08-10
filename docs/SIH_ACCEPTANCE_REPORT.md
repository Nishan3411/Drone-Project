# SIH1416 acceptance closure report

Acceptance date: 10 August 2026

## Final decision

**SIH DEMO READY: YES**

**Verified prototype readiness: 87%.** The mandatory continuous rescue journey passed three consecutive times. This is an SIH software-prototype approval, not a claim that physical drone hardware or production infrastructure has been certified.

## Verified evidence

| Gate                             | Result                                                    |
| -------------------------------- | --------------------------------------------------------- |
| Continuous genuine rescue run 1  | PASS (21.9 s)                                             |
| Continuous genuine rescue run 2  | PASS (20.3 s)                                             |
| Continuous genuine rescue run 3  | PASS (18.0 s)                                             |
| Browser regression suite         | PASS, 3/3                                                 |
| Unit/API suite                   | PASS, 64/64 across 12 files                               |
| MySQL integration suite          | PASS, 5/5                                                 |
| Frontend and backend type checks | PASS                                                      |
| Production build                 | PASS                                                      |
| Database migration               | PASS                                                      |
| Lint                             | PASS with 0 errors; 15 non-blocking Fast Refresh warnings |
| Patch/format validation          | PASS                                                      |

Each continuous run uses the real browser YOLO inference path and a generated local person fixture, then performs operator verification, persisted alert creation, response-mission planning, three waypoint validation, commander payload authorization, simulator dispatch, simulator-generated telemetry, waypoint/target events, payload acknowledgement and evidence, mission completion, and alert resolution. The backend is restarted and the browser Socket.IO connection is observed disconnecting and reconnecting before MySQL-restored state and duplicate-command prevention are asserted.

## Defects found and fixed during closure

- A confirmed location now persists an already-detected AI result without requiring the same image to be uploaded again.
- Detection verification now records the operator, time, and explicit verification reason.
- Response missions inherit authorized mission members.
- Supply missions and rescue targets use the correct response-mission-to-detection relationship.
- Telemetry and delivery evidence have authenticated read APIs and repository queries.
- MySQL telemetry timestamps are normalized correctly.
- Simulator sequence numbers resume from persisted drone state after backend restart.
- Live mission listing no longer queries a nonexistent progress column.
- Acceptance test helpers now satisfy the repository's lint and type gates.

## Remaining production limitations

- Drone flight, geofencing, and payload release are simulated; no physical flight controller is certified.
- Real email delivery depends on a valid Resend key and permitted sender/domain configuration.
- Webcam and video behavior still depend on the browser, device, and permissions; field accuracy needs a representative disaster-media benchmark.
- The model detects supported object classes. It does not recognize identities or prove that a detected person is alive.
- Browser GPS accuracy is device-dependent, and uploaded media cannot reliably reveal the sender's location.
- First model loading can require network access unless model assets are packaged locally.
- Analytics, exports, backup/retention, controlled database-outage recovery, TLS, deployment monitoring, and physical-hardware safety certification remain production hardening work.
- Dependency scanning previously reported inherited `sharp/libvips` advisories without an available upstream fix; this should be monitored before deployment.

## Closure

The acceptance gate is closed as **PASS** for an SIH software demonstration. Run `npm run test:acceptance` to reproduce the three-run evidence and `npm run test:e2e` for the focused browser regressions.
