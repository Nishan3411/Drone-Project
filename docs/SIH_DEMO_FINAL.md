# Final 2–3 minute SIH demonstration

## Before judges arrive

1. Use `DATA_MODE=demo` and `VITE_DATA_MODE=demo`; start backend and frontend.
2. Load the AI model once while internet is available and keep the deterministic, legally usable person asset ready locally.
3. Sign in as commander and select **Reset scenario**. Confirm the footer says **DEMO / SIMULATION MODE**.
4. Sign in as the operator and keep Rescue Detection open. Do not spend presentation time on login unless asked.

## Demonstration sequence

**0:00–0:30 — Genuine AI and human verification**

Upload the prepared person image/video. Point out the genuine model class, confidence, bounding box, track ID and activity. Explain that pixels stay in the browser and that AI does not identify the person. Select **Confirmed Person** to demonstrate the human safety gate.

**0:30–0:55 — Alert response**

Open Alert Center. Show the verified target, evidence metadata and location source. Acknowledge, assign and start the response. Emphasize that a false or low-confidence detection cannot automatically create a rescue action.

**0:55–1:25 — Mission and route**

Create the response mission, open Mission Planner, add/show the approach and target waypoints, run **SIMULATED GEOFENCE VALIDATION**, and submit. Switch to commander authorization and point out role separation.

**1:25–2:05 — Application-level simulator**

Explain clearly that this is an application-level simulator. Dispatch the authorized mission, then show command acknowledgement, telemetry, map movement, waypoint arrival and target reached. Do not call it a physical drone or AirSim/PX4.

**2:05–2:35 — Safe simulated supply delivery**

Select Food/Water and a safe quantity. Show unit weight, total weight, capacity and authorization. Execute **SIMULATED PAYLOAD RELEASE** and display immutable delivery evidence.

**2:35–3:00 — Traceability**

Complete the mission, resolve the alert, and open Mission History/Audit. Summarize the trace: detection → operator verification → alert → route → commander authorization → simulator → delivery evidence.

## Judge questions

- **What if AI is wrong?** Show low-confidence/false-detection controls; server rules prevent animal or low-confidence confirmation as a person.
- **What if the drone disconnects?** Explain stale/disconnected state, no generated live success, and provider-based recovery.
- **Can admin fly it?** No. Admin is operationally read-only and the backend returns 403.
- **Can anyone register?** No. Public registration is disabled; administrators create users and assign roles after email verification.
- **Is the drone/payload real?** The prototype uses an application-level drone simulator and simulated payload provider; physical integration is future work.

## Recovery

If camera/model access fails, show the explicit unavailable state and use the prepared local asset after connectivity returns. Never describe an unavailable inference as “no person detected.” If demo state becomes inconsistent, sign in as commander and use **Reset scenario**; the action resets only deterministic demo state and never runs in live mode.
