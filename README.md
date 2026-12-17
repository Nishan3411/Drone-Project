# Aegis Command

AegisDrone AI — Autonomous Drone Mission Intelligence Platform

Act as an elite product designer, UI/UX architect, and senior React frontend engineer.

Design and build a premium, futuristic, highly polished web-based AI Drone Mission Control Platform for Smart India Hackathon (SIH1416).

This must NOT look like:

a generic admin dashboard

a student project

a Bootstrap template

a basic analytics dashboard

an overly flashy sci-fi concept

It should look and feel like a real operational command platform combining:

Aerospace Mission Control + AI Intelligence Dashboard + Drone Ground Control Station + Modern Security Operations Center

The interface must communicate precision, intelligence, safety, reliability, and real-time situational awareness.

1. PRODUCT PURPOSE

AegisDrone AI is an autonomous drone intelligence platform capable of:

Live drone monitoring

AI-powered target/object detection

Real-time object tracking

GPS target localization

Intelligent alert generation

Mission planning and monitoring

Precision payload delivery

Drone telemetry monitoring

Human-in-the-loop authorization

Mission analytics and replay

The dashboard acts as the central command center connecting:

Drone → Camera → Edge AI → Target Detection → Verification → Decision Engine → Alert / Payload Action → Mission Analytics

The most important UX principle:

An operator must understand the current mission situation within 3–5 seconds of opening the dashboard.

2. FRONTEND TECHNOLOGY

Build using:

React.js

TypeScript

Tailwind CSS

shadcn/ui where useful

Lucide React icons

Recharts for analytics

Leaflet/OpenStreetMap-compatible map UI

React Router

Component-based architecture

The backend will eventually use:

Node.js + Express.js + MySQL + Socket.IO

For now, create realistic mock data and structure the frontend so APIs and WebSocket data can easily replace the mock data later.

Do NOT tightly couple UI components to mock data.

3. DESIGN DIRECTION

Create a sophisticated dark aerospace interface.

Primary background:
#07111F

Secondary background:
#0B1628

Card surfaces:
#101D30

Elevated surfaces:
#142238

Primary accent:
#22D3EE

Secondary accent:
#3B82F6

Success:
#22C55E

Warning:
#F59E0B

Critical:
#EF4444

Text primary:
#F8FAFC

Text secondary:
#94A3B8

Borders:
rgba(148,163,184,0.12)

Use cyan/blue for:

active systems

selected navigation

live telemetry

AI detection

map routes

Use green only for confirmed healthy/success states.

Use amber only for warnings.

Use red ONLY for critical conditions, emergency actions, failures, and dangerous alerts.

Do not cover everything in neon.

Use subtle:

gradients

glass effects

thin technical borders

soft shadows

restrained glows

grid patterns

radar-inspired details

micro animations

The design should remain professional and believable.

4. TYPOGRAPHY

Primary UI font:
Inter

Display/headings:
Space Grotesk

Telemetry/numeric data:
JetBrains Mono

Typography hierarchy:

Page title:
28–32px / 700

Section heading:
18–20px / 600

Card title:
13–15px / 600

Body:
13–14px

Telemetry numbers:
22–30px / JetBrains Mono / 600

Small metadata:
11–12px

Do not use oversized marketing-website typography inside the dashboard.

5. GLOBAL APPLICATION LAYOUT

Create a desktop-first responsive mission-control application.

Structure:

LEFT SIDEBAR +
TOP COMMAND BAR +
MAIN OPERATIONAL WORKSPACE

Sidebar width approximately 240px expanded.

Create collapsible sidebar support.

Sidebar logo:

AegisDrone AI

Small subtitle:
Autonomous Mission Intelligence

Navigation:

01 Mission Dashboard
02 Live Detection
03 Map & Navigation
04 Payload Control
05 Alert Center
06 Mission History
07 Analytics
08 Settings

Use appropriate Lucide icons.

At the bottom:

System Status
● All Systems Operational

Operator profile.

6. TOP COMMAND BAR

Create a compact top status bar.

Left:
Mission identifier

Example:

MISSION / AG-2026-042

Status:
● LIVE MISSION

Center/right telemetry summary:

Connection: SECURE
GPS: 14 Satellites
AI Engine: ACTIVE
Network: 92%
UTC / mission time

Add:

Notification icon
Fullscreen control
Operator profile

The bar should resemble a professional operational system rather than normal website navigation.

7. PAGE 1 — MISSION DASHBOARD

This is the HERO SCREEN of the entire project.

It must immediately impress SIH evaluators.

Create top telemetry cards:

BATTERY
78%
Est. 24 min

ALTITUDE
84.2 m

SPEED
12.4 m/s

SIGNAL
92%

GPS
LOCKED

PAYLOAD
ARMED / SAFE depending on mission state

Use compact cards rather than huge widgets.

Include small trend indicators where useful.

LIVE DRONE CAMERA

Make this one of the largest components.

Display realistic simulated aerial footage placeholder.

Overlay a professional HUD.

Include:

REC indicator
LIVE
FPS
resolution
coordinates
altitude
camera mode
timestamp

Show AI bounding boxes around detected objects.

Example:

PERSON
94.8%

VEHICLE
87.2%

Use thin cyan bounding boxes.

Selected/high-priority target can use amber.

Include subtle crosshair/targeting elements.

Do NOT make it look like a video player.

It should feel like an AI surveillance/mission camera.

8. AI TARGET INTELLIGENCE PANEL

Beside or below the camera create:

TARGET INTELLIGENCE

Selected Target:
Human

AI Confidence:
94.8%

Tracking:
LOCKED

Coordinates:
23.0225° N
72.5714° E

Priority:
HIGH

Detection ID:
TGT-0842

First detected:
14:32:08

Add an AI reasoning section:

AI DECISION

✓ Target detected
✓ Confidence threshold passed
✓ Target continuously tracked
✓ GPS position verified
✓ Inside authorized operation zone

Recommendation:

PAYLOAD DELIVERY ELIGIBLE

Then display:

"Awaiting Operator Authorization"

This section is extremely important.

The UI should visually communicate that AI assists decision-making but critical payload actions remain safely controlled.

9. LIVE MAP / GPS

Create a dark tactical map interface.

Show:

Drone location
Home/base
Current target
Mission route
Waypoints
Completed route
Projected route
Geofence boundary
Restricted/no-fly zone
Payload drop location

Use different visual treatments for each.

Drone marker should clearly show heading.

Add:

Zoom controls
Center-on-drone
Map layers
Route visibility toggle

Map header:

LIVE MISSION MAP

Coordinates and GPS lock status should be visible.

Make the map look operational and clean rather than decorative.

10. MISSION CONTROLS

Create a dedicated mission-control strip/panel.

Actions:

START
PAUSE
RESUME
RETURN TO HOME
MANUAL OVERRIDE

Create a clearly separated:

EMERGENCY STOP

Emergency Stop must use red and require confirmation.

Payload release should NOT be a casual one-click button.

Use an authorization interaction such as:

AUTHORIZE PAYLOAD

→ confirmation modal

Show:

Target
Coordinates
Payload
AI confidence
Authorization status

Then require operator confirmation.

This demonstrates human-in-the-loop safety.

11. ALERT CENTER

Create a real-time alert timeline.

Examples:

14:32:08
TARGET DETECTED
Human detected
Confidence 94.8%

14:31:42
GEOFENCE WARNING
Drone approaching Zone B boundary

14:29:17
PAYLOAD READY
Medical Kit #01 armed

14:27:03
MISSION STARTED
Autonomous flight initiated

Severity levels:

INFO
WARNING
HIGH
CRITICAL

Use color sparingly.

Include timestamp, icon, message and severity.

New alerts can animate subtly into the timeline.

12. DRONE TELEMETRY PANEL

Show:

Battery
Altitude
Ground speed
Vertical speed
Distance from home
Flight time
GPS satellites
Signal quality
CPU/AI processor temperature
Wind speed
Heading

Use gauges only where gauges improve understanding.

Prefer compact numbers, progress bars, sparklines and status indicators.

Avoid filling the interface with circular speedometers.

13. LIVE DETECTION PAGE

Create a dedicated AI monitoring workspace.

Main camera occupies approximately 65–70% of screen.

Right side:

DETECTED OBJECTS

Example rows:

TGT-0842
Human
94.8%
TRACKING

TGT-0841
Vehicle
87.2%
MONITORING

TGT-0839
Human
91.4%
LOST

Allow selecting a detection.

Selected detection opens:

AI confidence
classification
GPS coordinates
first detection
last detection
tracking duration
priority
decision status

Include confidence history chart.

Create filters:

All
Human
Vehicle
Fire
Unknown

14. MAP & NAVIGATION PAGE

Create a large mission planning interface.

Map should dominate the page.

Left panel:

MISSION ROUTE

HOME
→ WP-01
→ WP-02
→ TARGET
→ DROP ZONE
→ RETURN

Right contextual panel:

Current waypoint
Distance
ETA
Altitude
Heading

Allow UI controls for:

Add waypoint
Remove waypoint
Set altitude
Create geofence
Mark restricted zone
Return home

This is UI simulation only.

15. PAYLOAD CONTROL PAGE

Make this visually serious and safety-focused.

Heading:

PAYLOAD MANAGEMENT

Display payload cards:

MEDICAL KIT #01

Status:
READY

Weight:
1.8 kg

Release mechanism:
LOCKED

Target:
TGT-0842

Coordinates:
23.0225° N, 72.5714° E

AI Recommendation:
AUTHORIZED CONDITION MET

Operator:
PENDING

Create a payload authorization workflow:

AI Verification
↓
Location Verification
↓
Safety Validation
↓
Operator Authorization
↓
Payload Release
↓
Drop Confirmation

Show each stage visually.

Never present payload release as an ordinary button.

16. ALERT CENTER PAGE

Build a professional incident/alert interface.

Top metrics:

Active Alerts
Critical
Warnings
Resolved Today

Main alert table:

Time
Severity
Event
Mission
Coordinates
Status
Action

Filters:

All
Critical
Warning
Detection
System
Payload
Navigation

Clicking an alert opens a detailed side drawer.

17. MISSION HISTORY

Create mission cards/table.

Fields:

Mission ID
Date
Duration
Distance
Detections
Alerts
Payload
Status

Example:

AG-2026-041
Completed
42 min
18.4 km
12 detections
3 alerts
1 payload delivery

Clicking opens:

MISSION REPLAY

Timeline:
Launch → waypoint → detection → alert → authorization → payload → return

Show route replay on map.

This feature should feel highly polished because it differentiates the project from basic drone dashboards.

18. ANALYTICS

Create useful operational analytics rather than generic charts.

Metrics:

Total Missions
Successful Missions
Flight Hours
Targets Detected
Payload Deliveries
Average Detection Confidence
Average Response Time

Charts:

Mission Success Rate
Detection Confidence Trend
Detection Categories
Battery Consumption
Response Time
Mission Activity

Use Recharts.

Charts should match the dark theme and remain clean.

19. PREDICTIVE BATTERY INTELLIGENCE

Create a smart battery component.

Instead of only:

Battery 38%

show:

BATTERY
38%

Estimated flight:
11 min 42 sec

Return-to-home requirement:
7 min 20 sec

Safety reserve:
4 min 22 sec

AI Status:
SAFE TO CONTINUE

When battery approaches unsafe limits:

AI Recommendation:
RETURN TO HOME

Use warning states intelligently.

20. OFFLINE / CONNECTION STATE

Demonstrate edge-AI capability.

Create states for:

CLOUD
CONNECTED

EDGE AI
ACTIVE

If internet/cloud connectivity disappears:

CLOUD CONNECTION LOST

EDGE AI REMAINS ACTIVE

Local Detection: ACTIVE
Navigation: ACTIVE
Mission Safety: ACTIVE

This should visually demonstrate that the drone does not become useless without internet connectivity.

21. MICROINTERACTIONS

Use subtle professional animations:

Telemetry values transition smoothly.

LIVE indicator softly pulses.

Drone map marker moves smoothly.

Detection bounding boxes animate when targets are acquired.

New alerts slide/fade into timeline.

Charts animate once on load.

Selected cards have subtle border illumination.

Sidebar navigation transitions smoothly.

Buttons have restrained hover states.

Mission route can have subtle directional movement.

Do NOT use:

bouncing
excessive glowing
constant animations
large spinning elements
gaming-style effects

Performance and clarity come first.

22. EMPTY / LOADING / FAILURE STATES

Design proper operational states.

Examples:

Connecting to Drone...

Acquiring GPS...

Initializing AI Engine...

Waiting for Telemetry...

No Active Mission

Camera Feed Lost

Weak Signal

GPS Degraded

AI Processor Offline

Payload Module Disconnected

Cloud Connection Lost — Edge AI Active

These states should look intentional and polished.

23. DEMO MODE

Because this will be demonstrated during SIH evaluation, add a frontend-only:

DEMO MISSION MODE

When enabled, simulate realistic changing data:

Battery slowly decreases.

GPS coordinates change.

Altitude fluctuates.

Drone moves along route.

AI detections appear.

Confidence scores change.

Alerts are generated.

Target becomes locked.

AI performs verification.

Payload authorization becomes available.

Mission progresses through stages.

This should make the dashboard feel alive even before the real drone/backend integration is complete.

Add a discreet:

DEMO MODE

indicator so simulated information is never represented as real live telemetry.

24. UX PRIORITY

Information priority must be:

Mission status

Critical alerts

Drone safety

AI target information

Location/navigation

Payload status

Telemetry

Analytics

Critical information must always visually outrank decorative elements.

25. RESPONSIVENESS

Primary target:
Desktop / laptop mission-control environment.

Optimize first for:
1440×900
1920×1080

Also support tablets.

On smaller screens:

Collapse sidebar.

Stack secondary panels.

Keep mission status and critical alerts visible.

Do NOT destroy the information hierarchy simply to make everything fit.

26. COMPONENT ARCHITECTURE

Create reusable components such as:

AppSidebar
TopCommandBar
MissionStatus
TelemetryCard
LiveDroneFeed
DetectionBoundingBox
TargetIntelligence
MissionMap
DroneMarker
WaypointMarker
GeofenceLayer
AlertTimeline
AlertItem
MissionControls
PayloadCard
PayloadAuthorization
BatteryPrediction
ConnectionStatus
AIStatus
MissionTimeline
AnalyticsCard
StatusBadge
ConfirmationDialog

Keep components modular and clean.

27. MOCK DATA

Create believable demonstration data.

Do not use:

Lorem ipsum
random meaningless numbers
"John Doe"
"Example mission"

Use realistic operational data such as:

Mission:
AG-2026-042

Drone:
AEGIS-D01

Mission Type:
Emergency Medical Delivery

Target:
TGT-0842

Payload:
Medical Kit #01

Location:
Ahmedabad Sector 07

AI Confidence:
94.8%

Battery:
78%

Altitude:
84.2 m

Signal:
92%

GPS:
14 Satellites

Flight Mode:
AUTO

Mission Status:
ACTIVE

28. ACCESSIBILITY & OPERATIONAL SAFETY

Never rely exclusively on color.

Critical states must have:

icon + text + color

Buttons must have clear labels.

Use strong contrast.

Confirmation required for:

Emergency Stop
Payload Release
Mission Abort
Manual Override

Prevent accidental activation of critical actions.

29. SIH PRESENTATION PRIORITY

The frontend should make evaluators immediately understand these innovations:

AI-powered autonomous target detection

Real-time drone intelligence

Edge AI / offline capability

Human-in-the-loop safety

Precision payload workflow

Intelligent GPS navigation

Predictive battery safety

Mission replay and analytics

Do not hide these features deep inside menus.

They should be clearly visible during a 3–5 minute demonstration.

30. FINAL QUALITY REQUIREMENT

Before considering the design complete, inspect every page.

Ask:

Does this look like software that could actually operate a drone?

Can an operator understand mission status immediately?

Are critical alerts impossible to miss?

Is information hierarchy obvious?

Does the interface feel professional rather than decorative?

Are AI decisions understandable?

Are dangerous actions protected?

Would this impress an SIH evaluator within the first 10 seconds?

If any answer is no, redesign that section.

Prioritize exceptional visual hierarchy, usability, consistency, operational credibility, and presentation quality over adding unnecessary features.

The final result should feel like a polished prototype of a real Autonomous Drone Mission Intelligence Platform, not simply another React dashboard.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
