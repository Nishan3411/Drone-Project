# AI Rescue Command

## Complete Project Report and Technical Documentation

**Project:** SIH1416 Disaster-Response Platform
**Document date:** 10 August 2026
**Status:** SIH software demonstration ready
**Verified prototype readiness:** 87%

---

## 1. Executive summary

AI Rescue Command is a disaster-response coordination platform designed to help rescue teams detect people and animals, verify potential rescue targets, create alerts, plan response missions, validate routes, authorize emergency supplies, monitor simulated drone flights, and preserve a complete operational history.

The system uses browser-based artificial intelligence to analyze webcam frames, images, and videos. AI results do not automatically trigger rescue actions. An authorized human operator must verify each detection before the platform creates a rescue alert. Commanders control mission authorization and supply dispatch, while observers receive read-only operational access and administrators manage users and monitor system activity.

The current implementation is a complete SIH software prototype. Drone telemetry, flight, geofencing, and payload release are provided by an application-level simulator. The platform is architected with provider boundaries so physical drone and payload systems can be integrated later without replacing the user interface, mission logic, safety controls, or database.

## 2. Problem statement

During floods, earthquakes, landslides, fires, and other disasters, responders may need to search large or inaccessible areas quickly. Conventional manual search can be slow, dangerous, and difficult to coordinate. Important information can also become fragmented across camera feeds, maps, radio messages, mission plans, and supply records.

The project addresses these problems by providing one coordinated platform for:

- detecting likely people and animals in camera or uploaded media;
- requiring human verification before escalation;
- recording target location and location accuracy;
- creating and managing rescue alerts;
- planning response routes and waypoints;
- authorizing food, medicine, or rescue-kit delivery;
- monitoring telemetry and mission progress in real time;
- preserving evidence, events, commands, and audit history;
- enforcing role-based permissions and administrative controls.

## 3. Project objectives

The principal objectives are:

1. Detect supported rescue-relevant objects through an AI-assisted media pipeline.
2. Keep a human operator in control of every rescue-target decision.
3. Convert verified targets into actionable, persisted rescue alerts.
4. Provide mission planning, waypoint ordering, and prototype geofence validation.
5. Enforce commander authorization for safety-sensitive payload actions.
6. Demonstrate flight, telemetry, acknowledgements, and delivery through a safe simulator.
7. Preserve state through MySQL and synchronize live changes with Socket.IO.
8. Protect the platform through authentication, RBAC, validation, rate limiting, and auditing.
9. Support deterministic demonstrations without presenting simulated behavior as physical hardware.
10. Maintain an extensible boundary for future drone, GIS, email, and payload providers.

## 4. Proposed solution

The solution consists of a React/TanStack browser application, a TypeScript Express API, MySQL persistence, authenticated Socket.IO communication, a local browser AI inference pipeline, and application-level drone and payload simulators.

```text
Camera / Image / Video
        |
        v
Browser YOLO inference and tracking
        |
        v
Human operator verification
        |
        v
Persisted rescue alert
        |
        v
Response mission + waypoints + route validation
        |
        v
Commander payload authorization
        |
        v
Application-level drone simulator
        |
        v
Telemetry + delivery evidence + mission history
```

REST and MySQL remain authoritative. Socket.IO delivers real-time notifications and telemetry, but reconnecting clients obtain current server state rather than treating transient browser state as the source of truth.

## 5. Users and roles

### 5.1 Observer

- Views permitted operational information.
- Cannot verify detections.
- Cannot change alerts or missions.
- Cannot authorize or dispatch payloads.
- Cannot manage users.

### 5.2 Operator

- Reviews AI detections.
- Marks detections as confirmed, false, or needing inspection.
- Manages permitted alert lifecycle actions.
- Creates response missions and plans routes.
- Cannot provide final commander authorization.

### 5.3 Commander

- Has operational visibility and operator capabilities where permitted.
- Assigns missions and authorizes safety-sensitive operations.
- Authorizes and dispatches supply missions.
- Can reset deterministic demo scenarios.

### 5.4 Administrator

- Uses a separate administration dashboard.
- Creates users and monitors verification status.
- Assigns roles after email verification.
- Suspends accounts and permanently deletes only suspended accounts.
- Reviews users, system activity, detections, alerts, and audit logs.
- Is denied rescue decisions, mission dispatch, and payload authorization by backend RBAC.

## 6. Functional modules

### 6.1 Authentication and account administration

Public registration is disabled. Administrators create accounts with a name, email address, and initial password. New accounts begin without an operational role and require email verification before activation. Passwords are stored as bcrypt hashes, while access tokens use signed JWT claims and server-side session records.

Authentication features include:

- login and logout;
- expiring access tokens;
- server-side session revocation;
- initial password change;
- password-reset challenge foundation;
- HMAC-protected, expiring, single-use email challenges;
- role assignment and suspension;
- administrator-only user management;
- audited deletion of suspended users.

Permanent user deletion requires the administrator to type `DELETE`. The backend repeats all permission and state checks, executes the operation in one transaction, deletes authentication data, preserves operational history, writes `USER_DELETED`, and notifies only administrator Socket.IO sessions.

### 6.2 AI rescue detection

Webcam, uploaded images, and uploaded videos use one browser inference pipeline. The implementation uses Transformers.js and a quantized YOLOv10n ONNX model trained on COCO object classes.

The pipeline provides:

- person, dog, cat, horse, and other configured rescue-class filtering;
- confidence thresholds and a separate review range;
- class-aware non-maximum suppression;
- bounding boxes and class labels;
- IoU-based temporal tracking;
- decaying track-level class scores;
- movement, stationary, or unavailable activity labels;
- explicit model loading and model-failure states;
- consistent processing for camera, image, and video sources.

Images and video pixels remain inside the browser in the current design. The backend receives detection and evidence metadata rather than performing identity recognition. The platform does not perform face recognition and does not claim that an RGB detection proves a person is alive, injured, or medically stable.

### 6.3 Location capture

The browser can request device geolocation after user permission. A captured location includes:

- latitude and longitude;
- browser-reported accuracy radius;
- capture time;
- source, such as device GPS, operator selected, or simulated;
- operator confirmation status;
- optional location photo retained in the browser interface.

Alerts and targets retain precise coordinates and location metadata. Poor or unconfirmed accuracy can be surfaced before safety-sensitive actions. Laptop location represents the camera/device position and must not automatically be described as the location where an uploaded photograph was originally captured.

### 6.4 Detection verification

AI output is advisory. An operator must choose one of the supported decisions:

- **Confirmed Person** — creates a verified rescue target and alert when safety rules pass;
- **Needs Inspection** — remains pending for human review;
- **False Detection** — records the decision without creating a rescue alert.

The backend prevents an animal or low-confidence result from being directly confirmed as a person. Verification stores the decision, operator, time, reason, model metadata, confidence, track information, and location evidence.

### 6.5 Alert Center

Verified rescue targets create persisted alerts. The alert state machine controls legal changes such as:

```text
CREATED -> ACKNOWLEDGED -> ASSIGNED -> IN_PROGRESS -> RESOLVED
```

Escalation and cancellation paths are also supported. The backend validates every transition and uses transactional protection for concurrent requests. Alert details contain target evidence, location source, coordinates, accuracy, assignment, timestamps, and response history.

### 6.6 Mission management and navigation

Operators and commanders can create response missions from qualified alerts. Mission capabilities include:

- mission creation from an alert;
- member assignment and access control;
- ordered waypoint creation, editing, and deletion;
- latitude, longitude, altitude, distance, and ordering validation;
- route submission and commander authorization;
- mission dispatch, progress, completion, failure, and cancellation;
- persisted mission events and reload recovery.

Route validation is labelled as simulated geofence validation. It demonstrates application safety logic and is not aviation authorization or official airspace clearance.

### 6.7 Supply delivery workflow

Verified rescue alerts can generate supply missions for:

- food and hydration;
- medicine;
- rescue kits.

The workflow validates payload type, quantity, unit weight, total weight, and configured drone capacity. Supply authorization has an expiry and is enforced by the server. Commands use idempotency protection so repeated requests cannot create duplicate releases.

Delivery evidence records the mission, target, payload, quantity, weight, operator, authorizer, dispatch time, delivery time, final status, and provider evidence. In the present prototype, release and delivery are explicitly simulated.

### 6.8 Drone provider and telemetry

The drone layer uses a provider interface with three operating boundaries:

| Mode      | Persistence                    | Behavior                                                   |
| --------- | ------------------------------ | ---------------------------------------------------------- |
| Demo      | Resettable deterministic state | Presentation scenario                                      |
| Simulator | MySQL                          | Provider-generated telemetry, events, and acknowledgements |
| Live      | MySQL                          | Fails closed until a real provider/device is connected     |

The application-level simulator produces:

- authenticated device identity;
- connection and heartbeat states;
- command acknowledgement;
- latitude, longitude, altitude, heading, speed, battery, signal, and satellites;
- waypoint and target-arrival events;
- mission completion;
- simulated payload acknowledgement and delivery evidence.

Telemetry sequence validation rejects stale or replayed samples. After backend restart, simulator sequence numbers resume from persisted state rather than replaying old data.

### 6.9 Mission history, analytics, and reporting

The history layer combines mission events, alert transitions, telemetry summaries, commands, detection decisions, and delivery evidence. Stored events survive backend restarts. Analytics and CSV report foundations are present, although expanded production reporting remains future work.

### 6.10 Real-time monitoring

Socket.IO provides authenticated rooms for administrators and mission participants. It carries:

- telemetry updates;
- mission lifecycle events;
- alert updates;
- AI metadata updates;
- supply mission events;
- administrator user-management events.

Administrator-only events, including `USER_DELETED`, are confined to the `admin` room. Automated browser testing proves that a second administrator updates immediately while an operational socket does not receive the deletion event.

## 7. System architecture

### 7.1 Frontend

- React 19
- TanStack Router and TanStack Start
- TanStack Query
- TypeScript
- Tailwind CSS and Radix UI
- Recharts
- Socket.IO client
- Transformers.js and ONNX Runtime Web

The frontend separates domain types, selectors, API services, socket services, providers, routes, and reusable UI components. Loading, error, empty, source-status, and safety states are displayed explicitly.

### 7.2 Backend

- Node.js and TypeScript
- Express 5
- Zod request validation
- MySQL2 promise client
- Socket.IO
- JWT and bcrypt
- Helmet, CORS, rate limiting, Pino HTTP logging

The backend contains route handlers, authorization middleware, repositories, workflow state machines, provider interfaces, telemetry validation, configuration validation, and health endpoints.

### 7.3 Database

MySQL stores:

- users, sessions, and authentication challenges;
- audit events and system settings;
- drones, missions, members, and waypoints;
- telemetry and commands;
- detections and alerts;
- payloads and authorizations;
- rescue supply missions and delivery evidence;
- geofences, mission events, and system logs.

Indexes support mission timelines, detection lookup, alert state queries, telemetry history, authentication challenges, sessions, and audit retrieval. Migrations are repeatable and preserve existing operational data.

## 8. Database retention and user deletion

Suspended-user deletion follows a deliberate retention policy.

### Permanently deleted

- user account row;
- email, display name, and password hash held by that account;
- authentication sessions;
- email-verification and password-reset challenges;
- mission membership/access rows.

### Preserved or anonymized

- detections and verification history;
- alerts and lifecycle history;
- missions and waypoints;
- telemetry and commands;
- mission events and audit events;
- authorization and delivery evidence;
- supply mission history.

Nullable user foreign keys are set to `NULL`. Historical internal identifiers already stored outside a live user foreign key can remain for accountability, but secrets and unnecessary personal data are not copied into the deletion audit event.

## 9. Security architecture

Security controls include:

- bcrypt password hashing;
- signed, expiring JWT access tokens;
- server-side session validation and revocation;
- server-enforced RBAC on every protected endpoint;
- administrator/operations dashboard separation;
- authenticated Socket.IO connections and rooms;
- Zod request validation;
- rate limits for login, authentication challenges, and APIs;
- Helmet security headers;
- restricted CORS configuration;
- redaction of authorization headers and cookies in HTTP logs;
- fail-closed live drone provider;
- idempotent command handling;
- payload authorization expiry;
- row locking and transactions for critical workflows;
- immutable audit and delivery evidence;
- exact typed confirmation for destructive deletion;
- startup validation that prevents unsafe production secrets and mode combinations.

Production deployment must add HTTPS/TLS termination, managed secrets, backup/restore operations, monitoring, alerting, incident response, and an infrastructure-level security review.

## 10. Important API groups

Representative routes include:

| Area           | Examples                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------- |
| Authentication | `/api/auth/login`, `/api/auth/logout`, `/api/auth/password/*`, `/api/auth/email/*`          |
| Administration | `/api/admin/users`, `/api/admin/audit-events`, `/api/admin/alerts`, `/api/admin/detections` |
| User deletion  | `DELETE /api/admin/users/:userId`                                                           |
| Detections     | `/api/rescue-detections`, `/api/rescue-detections/:id/verify`                               |
| Alerts         | `/api/alerts/:id/*`, `/api/missions/:id/alerts`                                             |
| Missions       | `/api/missions`, `/api/missions/:id/*`                                                      |
| Waypoints      | `/api/missions/:id/waypoints`                                                               |
| Supplies       | `/api/rescue-supply-missions`, `/api/rescue-supply-missions/:id/*`                          |
| Telemetry      | `/api/missions/:id/telemetry`                                                               |
| Evidence       | `/api/missions/:id/delivery-evidence`                                                       |
| Health         | `/health/live`, `/health/ready`                                                             |

All protected operations require a bearer token. Role and mission-access decisions are made by the backend, not by hidden frontend buttons.

## 11. Installation and setup

### 11.1 Requirements

- Node.js 22 or newer;
- npm;
- MySQL 8;
- Chrome or Chromium-compatible browser;
- camera and geolocation permissions when testing those features;
- internet access for the first model download unless model weights are packaged locally.

XAMPP is not required when a normal MySQL Server installation is available. MySQL Workbench is optional and can be used to inspect the database.

### 11.2 Install dependencies

```powershell
npm install
```

### 11.3 Configure environment

Copy `.env.example` to `.env` and provide local values. Never commit real database passwords, JWT secrets, Resend keys, or simulator device secrets.

Essential settings include:

```env
PORT=4000
CLIENT_URL=http://localhost:8080
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=aegis_drone
DB_USER=aegis
DB_PASSWORD=your-local-password
JWT_SECRET=replace-with-a-long-random-secret
DATA_MODE=simulator
DRONE_PROVIDER=simulator
```

### 11.4 Prepare MySQL

```powershell
npm run db:migrate
npm run db:seed
```

The seed creates the controlled demonstration accounts and baseline resources. Change deployment credentials before any non-local use.

### 11.5 Run frontend and backend

Terminal 1:

```powershell
npm run dev:server
```

Terminal 2:

```powershell
npm run dev
```

Open `http://localhost:8080/login`.

## 12. Operating modes

### Demo mode

Use for a deterministic presentation. The commander can reset the scenario. Demo data is clearly labelled and cannot be confused with live provider output.

```env
DATA_MODE=demo
DRONE_PROVIDER=demo
VITE_DATA_MODE=demo
```

### Simulator mode

Use for the integrated MySQL-backed rescue workflow and provider-generated flight behavior.

```env
DATA_MODE=simulator
DRONE_PROVIDER=simulator
VITE_DATA_MODE=simulator
```

### Live mode

Use only after a real drone provider is implemented and secured. The existing live boundary does not invent telemetry or success responses when no device is connected.

## 13. Testing and verified evidence

The final verified results are:

| Validation                 | Result                                          |
| -------------------------- | ----------------------------------------------- |
| Unit and API tests         | 67/67 passed across 13 files                    |
| MySQL integration tests    | 8/8 passed                                      |
| Focused browser E2E        | 4/4 passed                                      |
| Continuous full acceptance | 3/3 passed                                      |
| Frontend TypeScript        | Passed                                          |
| Backend TypeScript         | Passed                                          |
| Production build           | Passed                                          |
| Database migration         | Passed                                          |
| ESLint                     | 0 errors; 15 non-blocking Fast Refresh warnings |
| Diff/format validation     | Passed                                          |

The continuous acceptance test covers genuine browser inference, location confirmation, operator verification, alert persistence, mission planning, three waypoints, route validation, commander authorization, simulator dispatch, provider telemetry, target arrival, payload evidence, completion, alert resolution, backend restart, Socket.IO reconnect, MySQL restoration, and duplicate-command prevention.

Run the validation commands with:

```powershell
npm test
npm run test:mysql
npm run test:e2e
npm run test:acceptance
npm run typecheck
npm run typecheck:server
npm run lint
npm run build
npm run db:migrate
git diff --check
```

## 14. Demonstration workflow

1. Sign in as an operator.
2. Open Rescue Detection.
3. Start the camera or upload the prepared person image.
4. Capture and confirm location.
5. Review the genuine detection and select **Confirmed Person**.
6. Open Alert Center and acknowledge, assign, and begin the response.
7. Create a response mission.
8. Add approach, search, and target waypoints.
9. Run simulated route/geofence validation.
10. Sign in as commander and authorize the mission.
11. Select food, medicine, or rescue kit and verify weight/capacity.
12. Dispatch through the application-level simulator.
13. Show telemetry, movement, waypoint arrival, and target reached.
14. Show simulated payload acknowledgement and delivery evidence.
15. Complete the mission, resolve the alert, and open history/audit records.

## 15. Innovation and strengths

- Browser-side AI keeps camera pixels local in the current architecture.
- Human verification prevents direct AI-to-rescue escalation.
- AI failure is distinguished from a genuine no-detection result.
- One end-to-end workflow connects detection, alerting, navigation, payload safety, telemetry, and history.
- Provider interfaces separate software demonstration from future physical hardware.
- Simulator telemetry and acknowledgements originate from the provider, not the browser.
- MySQL and event history preserve operational state through restarts.
- Backend RBAC prevents administrators or observers from bypassing safety roles.
- Destructive user deletion is transactional, audited, and retention-aware.
- Demo, simulator, and live modes have explicit safety labels and startup constraints.

## 16. Known limitations

The following limitations must be communicated honestly:

- No physical drone or flight controller is currently connected.
- Payload delivery and geofence approval are simulated.
- The AI detects supported object classes but does not identify people.
- RGB detection cannot prove life, injury, or medical condition.
- Real-world accuracy has not been measured on a curated disaster dataset.
- Webcam, browser GPS, and inference speed vary by device.
- Uploaded images do not reliably provide the sender's location or original capture location.
- First AI-model loading may need internet access.
- Production email requires a permitted and verified provider sender.
- Production TLS, secrets management, backups, monitoring, load tests, and controlled database-outage recovery remain.
- Physical deployment would require aviation, privacy, safety, and disaster-response authority approval.

## 17. Future scope

Recommended future phases are:

1. Integrate PX4, MAVLink, AirSim, or an approved physical flight controller through the provider interface.
2. Connect a real camera stream with drone GPS and camera calibration.
3. Package licensed model weights and map assets for fully offline deployment.
4. Build and evaluate a representative disaster-media benchmark.
5. Add thermal imaging or other sensors for improved rescue assessment without making unsupported medical claims.
6. Integrate a production GIS provider, terrain data, and official restricted airspace sources.
7. Add managed email/SMS providers, MFA/passkeys, recovery codes, and device/session management.
8. Add production dashboards, tracing, metrics, alerts, backups, and disaster recovery.
9. Perform penetration testing, threat modelling, and dependency remediation.
10. Obtain regulatory, privacy, and physical safety approval before real-world flight or payload release.

## 18. Conclusion

AI Rescue Command demonstrates a complete software workflow for AI-assisted disaster-response coordination. It combines genuine browser inference, human verification, persistent alert and mission management, safe payload authorization, real-time simulated telemetry, immutable evidence, role separation, and auditability.

The system is ready for an SIH software demonstration and has passed its defined acceptance boundary. Its strongest design principle is that AI and simulation assist human responders without silently claiming identity, life status, aviation approval, physical flight, or delivery that the system cannot prove. Future work can concentrate on physical providers, field accuracy, offline deployment, and production operations while retaining the existing mission and safety architecture.

## 19. Related documentation

- `docs/FINAL_AUDIT.md`
- `docs/SIH_FINAL_VALIDATION.md`
- `docs/SIH_ACCEPTANCE_REPORT.md`
- `docs/SIH_ACCEPTANCE_TEST.md`
- `docs/SIH_FINAL_ARCHITECTURE.md`
- `docs/SIH_DEMO_FINAL.md`
- `docs/AUTHENTICATION.md`
- `docs/AI_DETECTION.md`
- `docs/SIMULATOR.md`
- `docs/SIH_LIMITATIONS.md`

## 20. Glossary

- **AI:** Artificial intelligence.
- **API:** Application programming interface.
- **COCO:** Common Objects in Context object-detection dataset.
- **GIS:** Geographic information system.
- **HMAC:** Keyed-hash message authentication code.
- **IoU:** Intersection over Union, used for detection association and suppression.
- **JWT:** JSON Web Token.
- **NMS:** Non-maximum suppression.
- **ONNX:** Open Neural Network Exchange model format.
- **RBAC:** Role-based access control.
- **SIH:** Smart India Hackathon.
- **Socket.IO:** Real-time client/server communication library.
- **Telemetry:** Time-series status and location data produced by a drone/provider.
- **Waypoint:** A planned geographic point in a mission route.
