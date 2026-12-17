# AegisDrone AI — SIH Demo Runbook

## Test environment isolation

Unit and API tests use `vitest.config.ts`, which forces deterministic DEMO mode before application
modules load and disables email/webhook integrations. These tests never inherit `DATA_MODE`, Resend
credentials, ports, or database settings from the developer's `.env` file. MySQL integration tests use
the separate `vitest.mysql.config.ts` and are the only automated tests allowed to connect to the
explicitly configured local database. Playwright uses isolated ports (`4100` API and `8180` frontend)
with DEMO mode and no external email provider, so it cannot reuse a running LIVE development server.

## Local startup

1. Copy `.env.example` to `.env` and keep `DATA_MODE=demo`.
2. Optional persistence: run `docker compose up -d mysql`, `npm run db:migrate`, then `npm run db:seed`.
3. Start the API with `npm run dev:server`.
4. Start the frontend with `npm run dev`.
5. Sign in with one of the safe demo accounts below. All use `AegisDemo!2026`:
   - `observer@aegis.local` — read-only
   - `operator@aegis.local` — detection verification and supply requests
   - `commander@aegis.local` — authorization and simulated dispatch/delivery
   - `admin@aegis.local` — user access and system settings

## Evaluator story

1. Open Mission Dashboard and point out the explicit **Demo Mode — Simulated Data** indicator.
2. Show telemetry, GPS movement, AI tracking, the tactical route, and cloud-loss resilience.
3. Open Live Detection and select `TGT-0842` to explain confidence and track continuity.
4. Open Payload Control. Emphasize that AI only recommends; it cannot authorize release.
5. Review location, geofence, weather, and ground-clearance evidence, then demonstrate operator confirmation.
6. Show the resulting immutable mission event/command status and mission analytics.
7. Use **Reset scenario** in the bottom bar before another evaluator run.

## Rescue detection milestone

1. Open **Rescue Detection** and choose **Start Camera**, or upload a JPG, PNG, MP4, WebM, OGG, or MOV file.
2. The first run downloads and caches the browser-local YOLOv10n model, so keep internet access available for initial model loading.
3. Show a person, dog, cat, horse, cow, elephant, or bird. The UI preserves the YOLO model's class ID and name and displays a stable track ID, bounding box, confidence, counts, and basic movement status.
4. Select **Confirmed Person**, **Needs Inspection**, or **False Detection**. AI never confirms a survivor by itself.
5. A confirmed person creates a rescue alert and mission event using the captured device, operator-selected, or simulated location metadata.
6. Camera frames and uploaded media remain in the browser; only structured detection metadata is sent to the API.
7. Open **Alert Center**, inspect the verified rescue alert, and select medicine, food/hydration, or a rescue kit. Enter a positive quantity and show the calculated unit weight, total weight, and 10 kg drone capacity check.
8. Choose **Create Supply Mission**. The server independently validates the verified target, stored location, quantity, payload weight, capacity, and absence of another active mission.
9. Advance the explicitly simulated state machine: **PENDING → AUTHORIZED → DISPATCHED → DELIVERED**. Authorization expires after five minutes by default, and invalid state jumps are rejected.
10. Point out the **SIMULATION** labels. Completion creates immutable delivery evidence and mission-history events; it never claims a physical payload release.
11. Open **Map & Navigation** to show the prominent verified-target marker. Open **Mission History** to show detection, verification, alert, mission creation, authorization, dispatch, and delivery events.

Optional AI configuration is documented in `.env.example`. Webcam access requires `localhost` or HTTPS and explicit browser permission.

Set `VITE_AI_DEBUG=true` before starting the frontend to display raw model class IDs, class names, confidence values, and bounding boxes. Predictions below `VITE_AI_CONFIDENCE_THRESHOLD` but at or above `VITE_AI_REVIEW_CONFIDENCE_THRESHOLD` are labelled **Needs inspection** and cannot be confirmed automatically.

For restart-safe live persistence, start MySQL, run `npm run db:migrate` and `npm run db:seed`, then use `DATA_MODE=live`. Confirm `/health/ready` reports the database as connected before demonstrating persistence. Live supply creation, authorization, dispatch, delivery evidence, history, and analytics use MySQL transactions and do not silently fall back to demo records. Demo mode intentionally retains its resettable in-memory scenario.

## Safety rules

- Never represent demo telemetry as physical drone telemetry.
- Payload release requires server authorization, an expiry window, operator identity, and an idempotency key.
- Manual override, RTH, abort, emergency stop, and payload release require confirmation.
- If the API, socket, camera, GPS, AI, or payload module is unavailable, demonstrate the degraded state rather than claiming connectivity.

## Authentication and live safety

### Email Delivery Configuration

Arbitrary-recipient verification can use Gmail SMTP with `EMAIL_PROVIDER=gmail`, `smtp.gmail.com`, port `465`, TLS enabled, a sender Gmail address, a Google App Password, and a matching `SMTP_FROM`. Never use the normal Gmail account password. Resend remains available with `EMAIL_PROVIDER=resend`, an API key, and a sender on a verified domain. Automated tests use `EMAIL_PROVIDER=test` and never send external messages. Exact variables and the manual inbox test are documented in `docs/AUTHENTICATION.md`.

- Every application API and Socket.IO connection requires a signed, expiring access token. Health
  probes remain public. Logout revokes the server session and disconnects the authenticated UI/socket.
- Passwords are bcrypt hashes. Login errors are deliberately generic, login attempts are rate-limited,
  and access tokens default to a one-hour lifetime (`ACCESS_TOKEN_TTL_SECONDS`).
- Role checks are enforced by the API, not only by hidden buttons. Live mission rooms and mission REST
  routes also require membership in `mission_members`; administrators have global access.
- Live authentication sessions, access changes, verification decisions, supply transitions, and other
  critical actions are written to database-backed audit records.
- `POST /api/auth/demo`, scenario reset, simulated GPS, simulated telemetry, and simulated delivery are
  DEMO-only. The UI mode is fixed at startup and cannot be switched by a browser toggle.
- In LIVE mode, unconfigured mission creation, route mutation, legacy payload commands, and the example
  AI adapter return `LIVE_OPERATION_UNAVAILABLE`; they never fall back to in-memory demo records.
- Passkeys/WebAuthn and SMS OTP remain deferred extension points. Email-code recovery is described
  below and requires an external delivery webhook in LIVE mode.

## Administration and account recovery

- LIVE users can create accounts with their real name, email address, password, and a requested
  Observer, Operator, or Commander role. Administrator cannot be selected during registration.
- New accounts move through `PENDING_VERIFICATION` → `PENDING_APPROVAL` → `ACTIVE`. Email verification
  is mandatory, and an existing administrator must approve the requested role and mission assignment
  before login is permitted.
- The application uses one shared operational dashboard with server-enforced role permissions. It does
  not duplicate the dashboard for each role; administrators receive additional user/audit controls.
- Administrators can manage account roles/statuses and inspect durable audit events from **Settings**.
- LIVE mode provides rate-limited email verification and password-reset code endpoints. Codes are
  HMAC-protected in `auth_challenges`, expire after ten minutes by default, are single-use, and are
  never returned by LIVE APIs or written to logs.
- Configure `RESEND_API_KEY` and a verified `EMAIL_FROM` address for real delivery through Resend, or
  configure `EMAIL_WEBHOOK_URL` with a trusted HTTPS mail-delivery webhook before using email codes.
  The webhook receives `from`, `to`, `subject`, and `text`. Without it, the UI reports that email
  delivery is not configured; the system does not pretend that a message was sent.
- Run `npm run test:mysql` with the local MySQL service available to verify real DATETIME writes and
  audit-schema compatibility. The regular unit suite remains deterministic and database-independent.
- Passkeys/WebAuthn and SMS OTP remain future hardening items.

## Live integration boundaries

- Rescue detections use `POST /api/rescue-detections`. The generic AI-device adapter is intentionally
  unavailable in LIVE mode until it is connected to durable device identity and persistence.
- flight/edge gateways send telemetry to `POST /api/integrations/telemetry`.
- web clients join `mission:<id>` Socket.IO rooms for sequenced telemetry, detections, and command acknowledgements.
- camera video should use WebRTC/HLS; Socket.IO carries overlay metadata only.

# Location-aware rescue workflow

The Rescue Detection screen can capture a camera frame and the browser's highest-accuracy device
location. Every location records its source, reported accuracy radius, capture time, and explicit
operator confirmation. Operators may correct the latitude/longitude manually; corrected markers are
stored as `operator_selected` rather than device GPS.

Verified rescue alerts show seven-decimal coordinates, source, accuracy, confirmation state, and a
Google Maps link. The mission map can switch between the demo mission area and a captured rescue
location, displays an accuracy circle, and uses separate colors for device GPS, operator-selected,
and simulated markers. Device-GPS supply missions require operator confirmation and accuracy of 100
metres or better; manually selected markers require operator confirmation. Simulated locations remain
available only for the deterministic demo workflow and are always labelled as simulated.

## Persistence verification status

The schema, migrations, repositories, transactions, indexes, seed accounts, sessions, audit records,
and restart-safe live read paths are implemented. Physical backend-restart persistence was **verified
on this workstation on 09 August 2026** against MySQL 8 on `127.0.0.1:3306`. The test created a
device-GPS-labelled test detection, confirmed it, created and advanced a supply mission to `DELIVERED`,
confirmed delivery evidence and history in MySQL, restarted the backend process, and successfully
retrieved the same delivered supply-mission ID, target, mission events, and audit records afterward.
This verifies software/database persistence only; it does not verify real drone hardware or physical
payload delivery. The successful test confirms that
the migrate → seed → create workflow → backend restart → re-query procedure succeeds.

# Phase 3: persisted live alert lifecycle

Verified rescue detections now create authoritative alerts with the lifecycle `CREATED → ACKNOWLEDGED → ASSIGNED → IN_PROGRESS → RESOLVED`. Commander-only escalation and cancellation branches are also supported. Live-mode creation and each transition persist the alert, mission event, and audit record in one MySQL transaction; transitions lock the alert row to prevent duplicate concurrent updates.

Operators can acknowledge, start, and resolve alerts assigned to them. Commanders can acknowledge, assign active verified mission members, start/resolve with override authority, escalate, or cancel. Observers and administrators have read-only access; the administrator dashboard receives lifecycle updates through Socket.IO.

Run `npm run db:migrate` before starting a live backend. Verification commands are `npm test`, `npm run test:mysql`, `npm run test:e2e`, `npm run typecheck`, `npm run typecheck:server`, and `npm run build`.

# Phase 4: live mission management and waypoint persistence

Verified in-progress alerts can now create traceable response missions. Missions use the server-owned lifecycle `DRAFT → PENDING → AUTHORIZED → DISPATCHED → IN_PROGRESS → COMPLETED`, with terminal `FAILED` and `CANCELLED` branches. Physical dispatch remains blocked with `DRONE_NOT_CONNECTED` until a real drone provider is installed.

Mission creation, assignment, lifecycle transitions, waypoint CRUD/resequencing, route validation, mission events, and audit records are transactional in MySQL. Route validation enforces 2–50 waypoints, finite coordinates, 1–120 metre altitude, a 100 km route limit, and a clearly labelled simulated regional geofence. Authorized routes are locked.

The Alert Center creates response missions and the Mission Planner loads persisted missions and waypoints, draws the authoritative planned route, validates it on the server, submits it for review, and supports commander assignment/authorization. Administrators receive read-only mission monitoring.
