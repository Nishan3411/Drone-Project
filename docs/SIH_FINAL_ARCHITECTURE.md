# SIH final architecture

```text
React/TanStack browser UI
  ├─ Local ONNX AI inference (camera/image/video)
  ├─ Authenticated REST client
  └─ Authenticated Socket.IO client
                 ↓
TypeScript Express API
  ├─ JWT session and server-enforced RBAC
  ├─ Validation, rate limits, security headers and audit
  ├─ Detection verification → Alert service
  ├─ Mission/waypoint/route service
  ├─ Drone provider interface → Application-level simulator
  └─ Payload provider interface → Simulated payload provider
                 ↓
MySQL repositories
  ├─ Users and verification challenges
  ├─ Detections, alerts and missions
  ├─ Waypoints, telemetry and commands
  └─ Supply missions, immutable evidence, events and audit logs
```

Socket.IO carries notifications and telemetry; REST/MySQL remain authoritative after reconnect. AI camera pixels remain in the browser in the current design; detection/evidence metadata is persisted.

## Operating modes

| Mode      | Purpose                                        | Persistence                                                       | Drone behavior                                                   | Safety label                           |
| --------- | ---------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------- |
| DEMO      | Deterministic judge presentation               | Resettable in-memory backend plus deterministic browser resources | Deterministic demo data                                          | `DEMO / SIMULATION MODE`               |
| SIMULATOR | Integrated application-level flight simulation | MySQL                                                             | Authenticated simulator provider, telemetry and acknowledgements | `APPLICATION-LEVEL SIMULATOR`          |
| LIVE      | Future real integration boundary               | MySQL                                                             | Live provider fails closed without a connected device            | No generated telemetry or fake success |

`DATA_MODE=simulator` uses the MySQL repository path while preserving externally visible simulator labeling. Mode is fixed at startup; a browser toggle cannot silently turn demo data into live data.

## Safety boundaries

- AI output is an estimate; only an authorized operator/commander can verify a suitable person detection.
- Low-confidence and animal detections cannot be confirmed as people server-side.
- Alerts and missions use explicit state machines and transactional row locking.
- Route validation is a **SIMULATED GEOFENCE VALIDATION**, not aviation approval.
- Mission and supply dispatch require role and state authorization.
- The simulator/provider creates command acknowledgement and delivery outcome; the browser cannot mark a command successful by itself.
- Administrators monitor operations but are denied operational mutations by the API.
