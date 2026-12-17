import { useMission } from "@/lib/mission-store";
import type { AlertItem, Severity } from "@/lib/mission-types";
import { cn } from "@/lib/utils";
import {
  AlertOctagon,
  AlertTriangle,
  Crosshair,
  Info,
  Navigation,
  Package,
  Cpu,
} from "lucide-react";
import { Panel } from "./primitives";

export const severityMeta: Record<
  Severity,
  { tone: string; border: string; icon: typeof Info; label: string }
> = {
  INFO: {
    tone: "text-primary",
    border: "border-primary/30",
    icon: Info,
    label: "INFO",
  },
  WARNING: {
    tone: "text-warning",
    border: "border-warning/35",
    icon: AlertTriangle,
    label: "WARNING",
  },
  HIGH: {
    tone: "text-warning",
    border: "border-warning/50",
    icon: AlertOctagon,
    label: "HIGH",
  },
  CRITICAL: {
    tone: "text-destructive",
    border: "border-destructive/50",
    icon: AlertOctagon,
    label: "CRITICAL",
  },
};

export const categoryIcon = {
  Detection: Crosshair,
  System: Cpu,
  Payload: Package,
  Navigation: Navigation,
} as const;

export function AlertRow({
  alert,
  onClick,
  selected,
}: {
  alert: AlertItem;
  onClick?: (() => void) | undefined;
  selected?: boolean | undefined;
}) {
  const meta = severityMeta[alert.severity];
  const Icon = meta.icon;
  const CatIcon = categoryIcon[alert.category];
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex w-full animate-[alert-in_0.35s_ease-out] items-start gap-2.5 border-l-2 bg-elevated/40 px-3 py-2.5 text-left transition-colors hover:bg-elevated",
        meta.border.replace("border-", "border-l-"),
        selected && "ring-selected bg-elevated",
      )}
    >
      <Icon className={cn("mt-0.5 size-4 shrink-0", meta.tone)} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="num text-[11px] text-muted-foreground">{alert.time}</span>
          <span className={cn("text-[11px] font-bold tracking-[0.1em]", meta.tone)}>
            {meta.label}
          </span>
          <CatIcon className="size-3 text-muted-foreground" />
        </div>
        <div className="truncate text-[12px] font-semibold text-foreground">{alert.title}</div>
        <div className="truncate text-[11px] text-muted-foreground">{alert.message}</div>
      </div>
      {!["RESOLVED", "CANCELLED"].includes(alert.status) && (
        <span className="mt-1 size-1.5 shrink-0 rounded-full bg-destructive animate-[pulse-live_2s_ease-in-out_infinite]" />
      )}
    </button>
  );
}

export function AlertTimeline({ className }: { className?: string | undefined }) {
  const { alerts } = useMission();
  return (
    <Panel
      title="ALERT CENTER"
      eyebrow="Real-time timeline"
      className={className}
      action={
        <span className="num text-[11px] text-muted-foreground">
          {alerts.filter((a) => !["RESOLVED", "CANCELLED"].includes(a.status)).length} active
        </span>
      }
      bodyClassName="min-h-0 flex-1 divide-y divide-border overflow-y-auto"
    >
      {alerts.slice(0, 12).map((a) => (
        <AlertRow key={a.id} alert={a} />
      ))}
    </Panel>
  );
}
