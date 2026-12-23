import { createFileRoute } from "@tanstack/react-router";
import { Moon, Sun } from "lucide-react";
import { Panel, DataRow, StatusBadge } from "@/components/aegis/primitives";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useMission } from "@/lib/mission-store";
import { useAuth } from "@/lib/auth-context";
import { detectorModelInfo } from "@/features/rescue-detection/yolo-detector";
import { useViewSettings, type Theme } from "@/lib/view-settings";
import { cn, humanize } from "@/lib/utils";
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
      { title: "Settings — AeroGuard" },
      {
        name: "description",
        content:
          "Display, detection thresholds, flight limits and safety rules for the rescue console.",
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
    <div className="flex items-start justify-between gap-4 border-b border-border/60 py-3.5 last:border-0">
      <div className="min-w-0">
        <div className="text-sm font-medium">{label}</div>
        <div className="text-sm text-muted-foreground">{hint}</div>
      </div>
      <div className="shrink-0 pt-0.5">{children}</div>
    </div>
  );
}

const THEMES: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: "dark", label: "Dark", icon: Moon },
  { value: "light", label: "Light", icon: Sun },
];

function SettingsPage() {
  const { demoMode, cloudConnected, setCloudConnected, drone } = useMission();
  const { user } = useAuth();
  const settings = useOperatorSettings();
  const view = useViewSettings();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            How the console looks and the rules it follows for {drone.id}. Changes apply at once and
            are saved in this browser.
          </p>
        </div>
        <Button variant="outline" onClick={resetOperatorSettings}>
          Restore defaults
        </Button>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Display" eyebrow="This browser" bodyClassName="px-4 py-1">
          <Row
            label="Theme"
            hint="Dark suits a control room. Light is easier to read on a projector."
          >
            <div
              role="radiogroup"
              aria-label="Theme"
              className="flex rounded-lg border border-border p-0.5"
            >
              {THEMES.map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={view.theme === value}
                  onClick={() => view.setTheme(value)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors",
                    view.theme === value
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="size-4" aria-hidden /> {label}
                </button>
              ))}
            </div>
          </Row>
          <Row
            label="Presentation mode"
            hint="For judges and projectors: bigger text, a light high-contrast theme and no sidebar. Present turns it on by itself."
          >
            <Switch
              aria-label="Presentation mode"
              checked={view.presenting}
              onCheckedChange={view.setPresenting}
            />
          </Row>
        </Panel>

        <Panel title="AI detection" eyebrow="Inference policy" bodyClassName="px-4 py-1">
          <Row
            label={`Confirmation threshold: ${settings.confidenceThreshold}%`}
            hint={`Below this, a detection is shown as a possible person and the operator must give a reason to confirm it. Below ${MIN_CONFIDENCE_THRESHOLD}% it is discarded.`}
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
          <Row label="Audio alerts" hint="Play a tone when a high or critical alert is raised.">
            <Switch
              aria-label="Audio alerts"
              checked={settings.audioAlerts}
              onCheckedChange={(audioAlerts) => updateOperatorSettings({ audioAlerts })}
            />
          </Row>
          <Row label="On-device AI" hint="Detection always runs in this browser; no cloud needed.">
            <StatusBadge tone="success">Always on</StatusBadge>
          </Row>
        </Panel>

        <Panel title="Flight limits" eyebrow="Autonomy" bodyClassName="px-4 py-1">
          <Row
            label={`Maximum waypoint altitude: ${settings.maxAltitude} m`}
            hint={`The mission planner rejects waypoints above this. The server's hard limit is ${SERVER_MAX_ALTITUDE_M} m.`}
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
            label="Return-to-home alert"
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
            <StatusBadge tone="success">Strict</StatusBadge>
          </Row>
        </Panel>

        <Panel title="Safety and approval" eyebrow="Human in the loop" bodyClassName="px-4 py-1">
          <Row
            label="Operator authorization"
            hint="Every drop needs a person to approve it, enforced by the server. It cannot be turned off."
          >
            <StatusBadge tone="success">Always required</StatusBadge>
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
            label="Data mode"
            hint="Set by the server environment; it cannot be changed from the browser."
          >
            <StatusBadge tone={demoMode ? "warning" : "success"}>
              {demoMode ? "Simulation" : "Live"}
            </StatusBadge>
          </Row>
        </Panel>

        <Panel title="Your profile" eyebrow="Session" bodyClassName="p-4">
          <DataRow label="Operator" value={user?.displayName ?? "—"} tone="primary" />
          <DataRow label="Role" value={user?.role ? humanize(user.role.toUpperCase()) : "—"} />
          <DataRow label="Operator ID" value={user?.id ?? "—"} />
          <DataRow label="Email" value={user?.email ?? "—"} />
          <DataRow label="Airframe" value={drone.id} />
          <DataRow
            label="Detector model"
            value={`${detectorModelInfo.architecture} · ${detectorModelInfo.format} (q8)`}
          />
          <DataRow
            label="Drop permission"
            value={user?.role === "commander" ? "Approve and dispatch" : "Request only"}
            tone={user?.role === "commander" ? "success" : "default"}
          />
        </Panel>
      </div>
    </div>
  );
}
