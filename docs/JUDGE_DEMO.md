# AeroGuard — 3-minute judge demo

One presenter drives, one speaks. Rehearse until it fits in 3 minutes. The longer
evaluator walkthrough is in `SIH_DEMO.md`; this is the version for a short slot.

## Before the judges arrive (5 minutes)

1. Start the API (`npm run dev:server`) and the frontend (`npm run dev`) in **demo mode**.
2. Open the app in Chrome at full screen (F11). Check that the header shows **Mission Active** and the bottom bar shows **Demo / Simulation mode**.
3. Open **Rescue Detection** once and click **Try flood video**, so the AI model is warm.
4. Click **Reset scenario** in the bottom bar (commander account) so every run starts identically.
5. Turn Wi-Fi off and repeat step 3. The AI model, runtime and fonts are bundled, so it must still work.
6. Keep the backup video open in another tab.

## Safest option: the guided demo (one click)

Signed in as the commander in demo mode, click **Present** in the bottom bar (or on the dashboard).
AeroGuard runs the whole rescue by itself, with a caption for each stage. It uses real AI
inference, real API calls and real server-side authorization. It takes about 45 seconds and ends
on the mission record. You talk over it; close the caption (×) at any time to take over by hand.

Use the manual flow below when judges want to click things themselves.

## Show-stoppers worth 20 seconds each

- **Field responder phone view:** open `/responder` on a phone (same Wi-Fi, signed in). It shows
  direction and distance to the person, the drone ETA, and an **I have reached the person**
  button that alerts the control room.
- **Flight replay:** Mission History → pick a mission → the drone replays its route on the street
  map, and each logged event pops up as it is reached.

## The story (say this first, 15 seconds)

> "After a flood, rescue teams lose hours searching for stranded people. AeroGuard puts an AI
> drone in the air that spots people, lets a human confirm them, and drops medical supplies,
> with a person approving every release."

## The flow (about 2½ minutes)

| Time | Screen               | Do                                                                      | Say                                                                      |
| ---- | -------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| 0:15 | Operations Dashboard | Point at telemetry, live map, AI target panel                           | "Live telemetry, GPS and AI tracking in one console."                    |
| 0:35 | Rescue Detection     | Click **Try flood video**, then **Freeze frame** when people show       | "Real YOLOv10 inference on real flood footage, in the browser, offline." |
| 0:55 | Rescue Detection     | Read the needs card, then confirm each person (write a reason if asked) | "The AI suggests what each person needs; a human confirms every one."    |
| 1:10 | Alert Center         | Open the new **RESCUE ALERT**, acknowledge, assign, start response      | "The confirmation becomes a tracked rescue alert."                       |
| 1:35 | Alert Center         | Create supply mission: medicine × 2                                     | "The server checks weight against the drone's 10 kg capacity."           |
| 1:55 | Alert Center         | Authorize → Dispatch → Confirm delivery                                 | "Authorization expires after 5 minutes. Every step is audited."          |
| 2:20 | Mission History      | Show the event trail                                                    | "Every decision is recorded: who, what and when."                        |

## Close (15 seconds)

> "Detection, human verification, supply delivery and a full audit trail, working offline.
> Next step: connecting to a PX4 flight controller to fly it on real hardware."

## Likely judge questions

- **Does it fly a real drone?** Not yet. It runs a simulator behind a drone-provider interface; PX4/ArduPilot over MAVLink is the next provider to add.
- **How accurate is the AI?** It uses COCO-trained YOLOv10n. We have not yet benchmarked it on aerial disaster footage. Be honest; see `SIH_LIMITATIONS.md`.
- **What if the network drops?** Detection runs on the device and needs no internet.
- **Can the AI release supplies by itself?** No. Release needs operator confirmation and commander authorization, enforced on the server.

## Before the competition

- The flood clip is Indian Air Force footage under the Government Open Data License (India);
  its credit shows on screen while it plays (details in `public/samples/CREDITS.md`). Keep it.
- In murky footage the AI often scores people below 90%. Confirming or authorizing them then
  needs a short written reason; that is deliberate, and a good point to make to judges.
