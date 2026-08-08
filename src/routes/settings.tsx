import { createFileRoute } from "@tanstack/react-router";
import { Panel, DataRow, StatusBadge } from "@/components/aegis/primitives";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { useMission } from "@/lib/mission-store";
import { useState } from "react";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "System Settings — AegisDrone AI" },
      {
        name: "description",
        content:
          "Configure detection thresholds, autonomy limits, failsafe behaviour and operator identity for the drone mission platform.",
      },
      { property: "og:title", content: "System Settings — AegisDrone AI" },
      {
        property: "og:description",
        content: "Tune AI thresholds, autonomy limits and failsafe policy for drone operations.",
      },
    ],
  }),
  component: SettingsPage,
});

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border/60 py-3 last:border-0">
      <div className="min-w-0">
        <div className="text-[12px] font-semibold">{label}</div>
        <div className="text-[11px] text-muted-foreground">{hint}</div>
      </div>
      <div className="shrink-0 pt-0.5">{children}</div>
    </div>
  );
}

function SettingsPage() {
  const { demoMode, setDemoMode, cloudConnected, setCloudConnected, drone, operator } =
    useMission();
  const [threshold, setThreshold] = useState([88]);
  const [maxAlt, setMaxAlt] = useState([120]);
  const [autoRth, setAutoRth] = useState(true);
  const [requireAuth, setRequireAuth] = useState(true);
  const [audio, setAudio] = useState(true);

  return (
    <div className="space-y-3">
      <div>
        <h1 className="font-display text-[28px] font-bold leading-tight">System Settings</h1>
        <p className="text-[12px] text-muted-foreground">
          Autonomy policy, AI thresholds and failsafe configuration for {drone.id}.
        </p>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title="AI DETECTION" eyebrow="Inference policy" bodyClassName="px-4 py-1">
          <Row
            label={`Confidence threshold — ${threshold[0]}%`}
            hint="Minimum confidence before a track becomes authorization-eligible."
          >
            <Slider
              value={threshold}
              onValueChange={setThreshold}
              min={50}
              max={99}
              step={1}
              className="w-[160px]"
            />
          </Row>
          <Row label="Audio alerts" hint="Play a tone when a HIGH severity detection is raised.">
            <Switch checked={audio} onCheckedChange={setAudio} />
          </Row>
          <Row label="Edge inference" hint="Run detection onboard when the cloud link degrades.">
            <StatusBadge tone="success">ENABLED</StatusBadge>
          </Row>
        </Panel>

        <Panel title="FLIGHT ENVELOPE" eyebrow="Autonomy limits" bodyClassName="px-4 py-1">
          <Row
            label={`Maximum altitude — ${maxAlt[0]} m`}
            hint="Hard ceiling enforced by the flight controller."
          >
            <Slider
              value={maxAlt}
              onValueChange={setMaxAlt}
              min={40}
              max={200}
              step={5}
              className="w-[160px]"
            />
          </Row>
          <Row
            label="Auto return-to-home"
            hint="Trigger RTH when battery reserve drops below 4 min."
          >
            <Switch checked={autoRth} onCheckedChange={setAutoRth} />
          </Row>
          <Row
            label="Geofence enforcement"
            hint="Block commands that would exit the mission corridor."
          >
            <StatusBadge tone="success">STRICT</StatusBadge>
          </Row>
        </Panel>

        <Panel title="SAFETY & AUTHORIZATION" eyebrow="Human-in-the-loop" bodyClassName="px-4 py-1">
          <Row
            label="Require operator authorization"
            hint="Payload release always needs an explicit human confirmation."
          >
            <Switch checked={requireAuth} onCheckedChange={setRequireAuth} />
          </Row>
          <Row label="Cloud sync" hint="Stream telemetry and detections to the ground station.">
            <Switch checked={cloudConnected} onCheckedChange={setCloudConnected} />
          </Row>
          <Row
            label="Runtime data mode"
            hint="Configured by the backend environment; cannot be changed from the browser."
          >
            <Switch checked={demoMode} onCheckedChange={setDemoMode} disabled />
          </Row>
        </Panel>

        <Panel title="OPERATOR PROFILE" eyebrow="Session" bodyClassName="p-4">
          <DataRow label="Operator" value={operator.name} tone="primary" />
          <DataRow label="Role" value={operator.role} />
          <DataRow label="Operator ID" value={operator.id} />
          <DataRow label="Airframe" value={drone.id} />
          <DataRow label="Firmware" value="AEGIS-FC 4.2.1" />
          <DataRow label="Detector model" value="aegis-yolo-v8n · int8" />
          <DataRow label="Clearance" value="LEVEL 3 — PAYLOAD RELEASE" tone="success" />
        </Panel>
      </div>
    </div>
  );
}
