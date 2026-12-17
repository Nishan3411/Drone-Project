import { batteryIntelligence, minSec, useMission } from "@/lib/mission-store";
import { cn } from "@/lib/utils";
import { BatteryMedium, Home, ShieldCheck, TriangleAlert } from "lucide-react";
import { Panel } from "./primitives";

export function BatteryPrediction({ className }: { className?: string | undefined }) {
  const { telemetry } = useMission();
  const bi = batteryIntelligence(telemetry.battery, telemetry.distanceHome);

  return (
    <Panel
      title="PREDICTIVE BATTERY INTELLIGENCE"
      eyebrow="Flight safety"
      className={className}
      bodyClassName="p-4 space-y-3"
    >
      <div className="flex items-end justify-between">
        <div>
          <div className="label-xs">Battery</div>
          <div
            className={cn(
              "num text-[30px] font-semibold leading-none",
              bi.safe ? "text-success" : "text-warning",
            )}
          >
            {telemetry.battery.toFixed(0)}%
          </div>
        </div>
        <BatteryMedium className={cn("size-6", bi.safe ? "text-success" : "text-warning")} />
      </div>

      <div className="h-2 overflow-hidden rounded-full bg-elevated">
        <div
          className={cn(
            "h-full rounded-full transition-all duration-1000",
            bi.safe ? "bg-success" : "bg-warning",
          )}
          style={{ width: `${telemetry.battery}%` }}
        />
      </div>

      <div className="grid grid-cols-3 gap-2">
        {[
          { label: "Est. flight", value: minSec(bi.totalMin), tone: "text-foreground" },
          { label: "RTH required", value: minSec(bi.rthMin), tone: "text-primary" },
          {
            label: "Safety reserve",
            value: minSec(bi.reserve),
            tone: bi.safe ? "text-success" : "text-destructive",
          },
        ].map((m) => (
          <div key={m.label} className="rounded-sm border border-border bg-elevated/50 px-2 py-1.5">
            <div className="label-xs">{m.label}</div>
            <div className={cn("num text-[12px] font-semibold", m.tone)}>{m.value}</div>
          </div>
        ))}
      </div>

      <div
        className={cn(
          "flex items-center gap-2 rounded-sm border px-3 py-2 text-[12px] font-semibold",
          bi.safe
            ? "border-success/30 bg-success/10 text-success"
            : "border-warning/40 bg-warning/10 text-warning",
        )}
      >
        {bi.safe ? <ShieldCheck className="size-4" /> : <TriangleAlert className="size-4" />}
        AI STATUS — {bi.status}
        {!bi.safe && <Home className="ml-auto size-4" />}
      </div>
    </Panel>
  );
}
