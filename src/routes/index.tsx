import { createFileRoute } from "@tanstack/react-router";
import { BatteryMedium, Gauge, Mountain, Package, Satellite, SignalHigh } from "lucide-react";
import { TelemetryCard } from "@/components/aegis/telemetry-card";
import { LiveDroneFeed } from "@/components/aegis/live-drone-feed";
import { TargetIntelligence } from "@/components/aegis/target-intelligence";
import { MissionMap } from "@/components/aegis/mission-map";
import { AlertTimeline } from "@/components/aegis/alert-timeline";
import { MissionControls, ConnectionStatus } from "@/components/aegis/mission-controls";
import { BatteryPrediction } from "@/components/aegis/battery-prediction";
import { TelemetryPanel } from "@/components/aegis/telemetry-panel";
import { RescueFocusCard } from "@/components/aegis/rescue-focus-card";
import { batteryIntelligence, useMission } from "@/lib/mission-store";
import { selectPrimaryPayload } from "@/domain/mission/selectors";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Mission Dashboard — AeroGuard" },
      {
        name: "description",
        content:
          "Live drone telemetry, AI target intelligence, tactical map and human-in-the-loop payload authorization in one mission dashboard.",
      },
      { property: "og:title", content: "Mission Dashboard — AeroGuard" },
      {
        property: "og:description",
        content: "Real-time autonomous drone mission intelligence and command console.",
      },
    ],
  }),
  component: Dashboard,
});

export function Dashboard() {
  const { telemetry, payloads, mission } = useMission();
  const bi = batteryIntelligence(telemetry.battery, telemetry.distanceHome);
  const payload = selectPrimaryPayload(payloads);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-[28px] font-bold leading-tight">Mission Dashboard</h1>
          <p className="text-[12px] text-muted-foreground">
            {mission.id} · {mission.operationArea} · Autonomous medical delivery sortie
          </p>
        </div>
      </div>

      <RescueFocusCard />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <TelemetryCard
          label="Battery"
          value={telemetry.battery.toFixed(0)}
          unit="%"
          tone={bi.safe ? "success" : "warning"}
          icon={<BatteryMedium className="size-4" />}
          meter={telemetry.battery}
          sub={`Est. ${Math.floor(bi.totalMin)} min remaining`}
        />
        <TelemetryCard
          label="Altitude"
          value={telemetry.altitude.toFixed(1)}
          unit="m"
          icon={<Mountain className="size-4" />}
          sub="AGL · corridor ceiling 120 m"
        />
        <TelemetryCard
          label="Speed"
          value={telemetry.speed.toFixed(1)}
          unit="m/s"
          icon={<Gauge className="size-4" />}
          sub={`Vertical ${telemetry.verticalSpeed.toFixed(1)} m/s`}
        />
        <TelemetryCard
          label="Signal"
          value={telemetry.signal.toFixed(0)}
          unit="%"
          tone={telemetry.signal > 75 ? "success" : "warning"}
          icon={<SignalHigh className="size-4" />}
          meter={telemetry.signal}
          sub="Encrypted C2 link"
        />
        <TelemetryCard
          label="GPS"
          value="LOCKED"
          tone="success"
          icon={<Satellite className="size-4" />}
          sub={`${telemetry.satellites} satellites · RTK fix`}
        />
        <TelemetryCard
          label="Payload"
          value={payload?.status === "RELEASED" ? "DELIVERED" : "ARMED"}
          tone={payload?.status === "RELEASED" ? "success" : "warning"}
          icon={<Package className="size-4" />}
          sub={payload?.name ?? "No payload"}
        />
      </div>

      <div className="grid gap-3 xl:grid-cols-[1.7fr_1fr]">
        <LiveDroneFeed className="h-[460px]" />
        <TargetIntelligence className="h-[460px]" />
      </div>

      <div className="grid gap-3 xl:grid-cols-[1.7fr_1fr]">
        <MissionMap className="h-[420px]" />
        <div className="grid gap-3">
          <MissionControls />
          <BatteryPrediction />
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-3">
        <AlertTimeline className="h-[340px]" />
        <TelemetryPanel className="h-[340px]" />
        <ConnectionStatus className="h-[340px]" />
      </div>
    </div>
  );
}
