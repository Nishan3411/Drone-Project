import { formatDuration, useMission } from "@/lib/mission-store";
import { cn } from "@/lib/utils";
import { Panel } from "./primitives";

function Bar({ value, tone }: { value: number; tone: string }) {
  return (
    <div className="mt-1 h-1 overflow-hidden rounded-full bg-elevated">
      <div
        className={cn("h-full rounded-full transition-all duration-700", tone)}
        style={{ width: `${Math.min(value, 100)}%` }}
      />
    </div>
  );
}

export function TelemetryPanel({ className }: { className?: string | undefined }) {
  const { telemetry } = useMission();

  const items: {
    label: string;
    value: string;
    bar?: { v: number; tone: string };
    tone?: string;
  }[] = [
    {
      label: "Battery",
      value: `${telemetry.battery.toFixed(0)}%`,
      bar: { v: telemetry.battery, tone: telemetry.battery > 30 ? "bg-success" : "bg-warning" },
    },
    { label: "Altitude", value: `${telemetry.altitude.toFixed(1)} m` },
    { label: "Ground speed", value: `${telemetry.speed.toFixed(1)} m/s` },
    {
      label: "Vertical speed",
      value: `${telemetry.verticalSpeed > 0 ? "+" : ""}${telemetry.verticalSpeed.toFixed(1)} m/s`,
    },
    { label: "Distance from home", value: `${telemetry.distanceHome.toFixed(2)} km` },
    { label: "Flight time", value: formatDuration(telemetry.flightTimeSec) },
    { label: "GPS satellites", value: `${telemetry.satellites}`, tone: "text-success" },
    {
      label: "Signal quality",
      value: `${telemetry.signal.toFixed(0)}%`,
      bar: { v: telemetry.signal, tone: telemetry.signal > 75 ? "bg-primary" : "bg-warning" },
    },
    {
      label: "AI processor temp",
      value: `${telemetry.cpuTemp.toFixed(1)} °C`,
      tone: telemetry.cpuTemp > 68 ? "text-warning" : "text-foreground",
    },
    {
      label: "Wind speed",
      value: `${telemetry.windSpeed.toFixed(1)} m/s`,
      tone: telemetry.windSpeed > 9 ? "text-warning" : "text-foreground",
    },
    { label: "Heading", value: `${telemetry.heading.toFixed(0)}°` },
  ];

  return (
    <Panel
      title="DRONE TELEMETRY"
      eyebrow="AEGIS-D01"
      className={className}
      bodyClassName="grid grid-cols-2 gap-x-4 gap-y-2 overflow-y-auto p-4 xl:grid-cols-3"
    >
      {items.map((it) => (
        <div key={it.label} className="min-w-0">
          <div className="label-xs truncate">{it.label}</div>
          <div className={cn("num text-[15px] font-semibold", it.tone ?? "text-foreground")}>
            {it.value}
          </div>
          {it.bar && <Bar value={it.bar.v} tone={it.bar.tone} />}
        </div>
      ))}
    </Panel>
  );
}
