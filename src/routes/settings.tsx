import { createFileRoute } from "@tanstack/react-router";
import { Panel, DataRow, StatusBadge } from "@/components/aegis/primitives";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useMission } from "@/lib/mission-store";
import { useAuth } from "@/lib/auth-context";
import { detectorModelInfo } from "@/features/rescue-detection/yolo-detector";
import {
  MIN_CONFIDENCE_THRESHOLD,
  SERVER_MAX_ALTITUDE_M,
  resetOperatorSettings,
  updateOperatorSettings,
  useOperatorSettings,
} from "@/lib/operator-settings";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "System Settings — AeroGuard" },
      {
        name: "description",
        content: "Configure detection thresholds, autonomy limits and failsafe behaviour.",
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
  const { demoMode, cloudConnected, setCloudConnected, drone } = useMission();
  const { user } = useAuth();
  const settings = useOperatorSettings();

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[28px] font-bold leading-tight">System Settings</h1>
          <p className="text-[12px] text-muted-foreground">
            Operational policy and failsafe configuration for {drone.id}. Changes apply immediately
            and are saved in this browser.
          </p>
        </div>
        <button
          onClick={resetOperatorSettings}
          className="rounded-sm border border-border px-3 py-1.5 text-[12px] font-semibold text-muted-foreground hover:border-primary/40 hover:text-primary"
        >
          Restore defaults
        </button>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title="AI DETECTION" eyebrow="Inference policy" bodyClassName="px-4 py-1">
          <Row
            label={`Confirmation threshold — ${settings.confidenceThreshold}%`}
            hint={`Detections below this are marked "possible" and need manual inspection. Below ${MIN_CONFIDENCE_THRESHOLD}% they are discarded.`}
          >
            <Slider
              aria-label="Confirmation threshold"
              value={[settings.confidenceThreshold]}
              onValueChange={([value]) =>
                value !== undefined && updateOperatorSettings({ confidenceThreshold: value })
              }
              min={MIN_CONFIDENCE_THRESHOLD}
              max={99}
              step={1}
              className="w-[160px]"
            />
          </Row>
          <Row
            label="Audio alerts"
            hint="Play a tone when a HIGH or CRITICAL detection alert is raised."
          >
            <Switch
              aria-label="Audio alerts"
              checked={settings.audioAlerts}
              onCheckedChange={(audioAlerts) => updateOperatorSettings({ audioAlerts })}
            />
          </Row>
          <Row
            label="Edge inference"
            hint="Detection always runs in this browser; no cloud needed."
          >
            <StatusBadge tone="success">ALWAYS ON</StatusBadge>
          </Row>
        </Panel>

        <Panel title="FLIGHT ENVELOPE" eyebrow="Autonomy limits" bodyClassName="px-4 py-1">
          <Row
            label={`Maximum waypoint altitude — ${settings.maxAltitude} m`}
            hint={`Mission Planner rejects waypoints above this. The server hard limit is ${SERVER_MAX_ALTITUDE_M} m.`}
          >
            <Slider
              aria-label="Maximum waypoint altitude"
              value={[settings.maxAltitude]}
              onValueChange={([value]) =>
                value !== undefined && updateOperatorSettings({ maxAltitude: value })
              }
              min={20}
              max={SERVER_MAX_ALTITUDE_M}
              step={5}
              className="w-[160px]"
            />
          </Row>
          <Row
            label="Auto return-to-home alert"
            hint="Raise a critical alert when the battery reserve drops below four minutes."
          >
            <Switch
              aria-label="Auto return-to-home alert"
              checked={settings.autoReturnHome}
              onCheckedChange={(autoReturnHome) => updateOperatorSettings({ autoReturnHome })}
            />
          </Row>
          <Row
            label="Geofence enforcement"
            hint="Routes are validated against the mission geofence on the server."
          >
            <StatusBadge tone="success">STRICT</StatusBadge>
          </Row>
        </Panel>

        <Panel title="SAFETY & AUTHORIZATION" eyebrow="Human-in-the-loop" bodyClassName="px-4 py-1">
          <Row
            label="Operator authorization"
            hint="Payload release always needs a human confirmation, enforced by the server. It cannot be turned off."
          >
            <StatusBadge tone="success">ALWAYS REQUIRED</StatusBadge>
          </Row>
          <Row
            label="Cloud sync"
            hint={
              demoMode
                ? "Simulated link: switch off to show how the console behaves when the cloud drops."
                : "Stream telemetry and detections to the ground station."
            }
          >
            <Switch
              aria-label="Cloud sync"
              checked={cloudConnected}
              onCheckedChange={setCloudConnected}
            />
          </Row>
          <Row
            label="Runtime data mode"
            hint="Set by the server environment; it cannot be changed from the browser."
          >
            <StatusBadge tone={demoMode ? "warning" : "success"}>
              {demoMode ? "DEMO / SIMULATION" : "LIVE"}
            </StatusBadge>
          </Row>
        </Panel>

        <Panel title="OPERATOR PROFILE" eyebrow="Session" bodyClassName="p-4">
          <DataRow label="Operator" value={user?.displayName ?? "—"} tone="primary" />
          <DataRow label="Role" value={(user?.role ?? "—").toUpperCase()} />
          <DataRow label="Operator ID" value={user?.id ?? "—"} />
          <DataRow label="Email" value={user?.email ?? "—"} />
          <DataRow label="Airframe" value={drone.id} />
          <DataRow
            label="Detector model"
            value={`${detectorModelInfo.architecture} · ${detectorModelInfo.format} (q8)`}
          />
          <DataRow
            label="Payload clearance"
            value={user?.role === "commander" ? "AUTHORIZE & DISPATCH" : "REQUEST ONLY"}
            tone={user?.role === "commander" ? "success" : "default"}
          />
        </Panel>
      </div>
    </div>
  );
}
