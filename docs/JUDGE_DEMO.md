# AeroGuard — 3-minute judge demo

One presenter drives, one speaks. Rehearse until it fits in 3 minutes. The longer
evaluator walkthrough is in `SIH_DEMO.md`; this is the version for a short slot.

## Before the judges arrive (5 minutes)

1. Start the API (`npm run dev:server`) and the frontend (`npm run dev`) in **demo mode**.
2. Open the app in Chrome at full screen (F11). Check that the header shows the **Simulation** badge.
3. Open **AI detection** once and press **Scan for people**, so the AI model is warm.
4. Click **Reset scenario** in the sidebar's **Demo mode** card (commander account) so every run starts identically.
5. Turn Wi-Fi off and repeat step 3. The AI model, runtime and fonts are bundled, so it must still work.
6. Keep the backup video open in another tab.

## Safest option: the guided demo (one click)

Click **Start guided demo** on the home page (it signs in as the demo commander), or **Present** in
the header. AeroGuard runs the whole rescue by itself, with a caption for each stage. It uses real
AI inference, real API calls and real server-side authorization. It takes about 80 seconds,
opens on the 3D flight view and ends on the mission record. At the dispatch step it shows the dashboard map, so the judges watch
the courier drone fly to each person and drop the kits; once every kit has landed it opens the
**Drones** page, with the courier flying home and the scout still searching. You talk over it;
close the caption (×) at any time to take over by hand.

Present also turns on **presentation mode**: bigger text, a light high-contrast theme for
projectors and no sidebar. It switches back when the demo ends. You can turn it on by hand with
the screen button in the header or in **Settings → Display**.

Use the manual flow below when judges want to click things themselves.

## Two drones, two jobs

| Drone     | ID        | Job                                                                                                                                                                                |
| --------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Scout   | AEGIS-D01 | Carries the camera. Its video goes through the AI, which turns each person into a GPS position.                                                                                    |
| 2 Courier | AEGIS-D02 | Waits at base with the kits (10 kg payload bay). On dispatch it loads every kit that fits, flies the shortest route through all drop points, drops each kit from 15 m and returns. |

The dashboard is one screen with no scrolling: the map in the middle, the people who need help on
the left (with the photo the scout took of each one), both drones on the right and the scout's
camera below them. The map draws the courier, its route, its ETA and a ripple where each kit lands. The courier runs on the server, so the alerts page, the
dashboard and the responder's phone all show the same flight. When it drops a kit, the server
marks that delivery done and logs it. Flight time is shown 6× faster for the demo, and the page
says so. If a ground team already gave the person a kit, **Ground team confirmed delivery** on
the alert makes the courier skip that drop.

The **Drones** page (sidebar, or **Details** next to either drone on the dashboard) shows the two
side by side:

- **Scout:** its camera, what it is doing, battery, height, speed and signal, and the people it
  found with their photos. Tabs below hold the flight controls (pause, return home, emergency
  stop), the battery forecast, all flight data and the connection status (with **Simulate loss**
  to show that detection keeps running on board without the cloud).
- **Courier:** what it is doing now, what is in its 10 kg kit bay, its route as a list of stops
  (each with the person's photo, the kit, the distance and the arrival time, or the time the kit
  was dropped) and every kit delivered this session.

**Map & missions** is the flight view: a tilted 3D map that flies along with the scout. It shows the
search route with its waypoints, what the camera covers on the ground, the horizon and compass, and
panels for mission status, flight mode and navigation. **Plan a mission** opens the mission planner
beside it. The demo scout is simulated, but it flies a real route: it turns, banks, lands at base
and takes off again.

### Satellite photos on the map (optional)

1. Make a free account at maptiler.com and copy a key from **API keys**.
2. Put it in `.env` as `VITE_MAPTILER_KEY=your-key`, then restart the website.
3. In the MapTiler dashboard, restrict the key to your own website address: browsers can see it.

Without a key or without internet the map uses the bundled street map, with the buildings in 3D
(their heights are approximate). To switch by hand, use the layers button on the map.

## Show-stoppers worth 20 seconds each

- **Field responder phone view:** open **Responder phone** (`/responder`) on a phone (same Wi-Fi,
  signed in). It shows the person's photo from the drone and what they need, direction and
  distance to them, the drone ETA, and an **I have reached the person** button that alerts the
  control room. With several people found, the responder picks who to go to.
- **Analytics:** every number comes from the session just run: time from confirmation to help for
  each person (split into approval, launch and flight), AI confidence against the 90% approval
  rule, what people needed and which kits were dropped. Nothing on the page is sample data.
- **Flight replay:** Mission History → pick a mission → the drone replays its route on the street
  map, and each logged event pops up as it is reached.

## The story (say this first, 15 seconds)

> "After a flood, rescue teams lose hours searching for stranded people. AeroGuard is software
> for any camera drone: a scout drone's AI spots people and fixes their GPS position, a human
> confirms them, and a courier drone drops the right kit at each location, with a person
> approving every release."

## The flow (about 2½ minutes)

| Time | Screen             | Do                                                                       | Say                                                                                      |
| ---- | ------------------ | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| 0:15 | Map & missions     | Let the scout fly for a few seconds; switch 2D/3D once                   | "The scout flies its search route; the blue patch is what its camera covers right now."  |
| 0:25 | Dashboard          | Point at the map, the two drones and the scout camera                    | "One screen: where the drones are, who needs help and what the scout sees."              |
| 0:35 | AI detection       | Press **Scan for people**, then **Pause to review** when people show     | "Real YOLOv10 inference in the browser, offline. This clip is AI-generated."             |
| 0:55 | AI detection       | Read the needs card, then confirm each person (write a reason if asked)  | "The AI suggests what each person needs; a human confirms every one."                    |
| 1:10 | Rescue board       | Open the person's card under **Needs response**; acknowledge, assign     | "Each confirmed person becomes a tracked rescue, with their photo."                      |
| 1:35 | Rescue board       | Create the supply mission (the AI's suggested kit is preselected)        | "The server checks weight against the drone's 10 kg capacity."                           |
| 1:55 | Rescue board       | Authorize → Dispatch courier, then go to the dashboard map               | "The scout hands the GPS point to the courier, which flies there and drops the kit."     |
| 2:10 | Drones             | Point at the courier's route and kit bay, then the scout still searching | "Each drone has one job; here is the courier's route, stop by stop, with arrival times." |
| 2:25 | Analytics, History | Show time-to-help per person, then the event trail                       | "Every number is from this run, and every decision is recorded: who, what, when."        |

## Close (15 seconds)

> "Detection, human verification, supply delivery and a full audit trail, working offline.
> Next step: connecting to a PX4 flight controller to fly it on real hardware."

## Likely judge questions

- **Does it fly a real drone?** Not yet. It runs a simulator behind a drone-provider interface; PX4/ArduPilot over MAVLink is the next provider to add.
- **Why two drones?** Searching needs a camera and endurance; carrying kits needs a payload bay. Splitting the jobs means the scout never stops searching while kits are flown out.
- **How exact is the drop point?** It is worked out from the scout's GPS, height and camera angle: about 5–15 m, shown as the accuracy circle on the map.
- **How accurate is the AI?** It uses COCO-trained YOLOv10n. We have not yet benchmarked it on aerial disaster footage. Be honest; see `SIH_LIMITATIONS.md`.
- **What if the network drops?** Detection runs on the device and needs no internet.
- **Can the AI release supplies by itself?** No. Release needs operator confirmation and commander authorization, enforced on the server.

## Before the competition

- The main demo video is AI-generated, and the page says so while it plays. Say it yourself before a
  judge asks. To show real footage, open **AI detection → Change source → Real rescue video**: it is
  Indian Air Force footage under the Government Open Data License (India). Keep both credits on
  screen (details in `public/samples/CREDITS.md`).
- The AI often scores distant or partly hidden people below 90%. Confirming or authorizing them then
  needs a short written reason; that is deliberate, and a good point to make to judges.
