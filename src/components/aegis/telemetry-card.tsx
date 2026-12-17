import { cn } from "@/lib/utils";
import { TrendingDown, TrendingUp } from "lucide-react";
import type { ReactNode } from "react";

export function TelemetryCard({
  label,
  value,
  unit,
  sub,
  icon,
  tone = "default",
  trend,
  spark,
  meter,
}: {
  label: string;
  value: string | number;
  unit?: string | undefined;
  sub?: ReactNode | undefined;
  icon?: ReactNode | undefined;
  tone?: "default" | "primary" | "success" | "warning" | "critical" | undefined;
  trend?: number | undefined;
  spark?: number[] | undefined;
  /** Optional 0–100 gauge drawn under the value; it glides between readings. */
  meter?: number | undefined;
}) {
  const accent =
    tone === "primary"
      ? "text-primary"
      : tone === "success"
        ? "text-success"
        : tone === "warning"
          ? "text-warning"
          : tone === "critical"
            ? "text-destructive"
            : "text-foreground";
  const bar =
    tone === "success"
      ? "bg-success"
      : tone === "warning"
        ? "bg-warning"
        : tone === "critical"
          ? "bg-destructive"
          : "bg-primary";

  return (
    <div className="panel group relative overflow-hidden px-3.5 py-3 transition-colors hover:border-primary/30">
      <div className={cn("absolute inset-x-0 top-0 h-px opacity-70", bar)} />
      <div className="flex items-center justify-between">
        <span className="label-xs">{label}</span>
        <span className={cn("opacity-70", accent)}>{icon}</span>
      </div>
      <div className="mt-1.5 flex items-baseline gap-1">
        <span className={cn("num text-[30px] font-semibold leading-none", accent)}>{value}</span>
        {unit && <span className="num text-[12px] text-muted-foreground">{unit}</span>}
        {typeof trend === "number" && (
          <span
            className={cn(
              "ml-auto inline-flex items-center gap-0.5 text-[10px] font-semibold",
              trend >= 0 ? "text-success" : "text-warning",
            )}
          >
            {trend >= 0 ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
            {Math.abs(trend).toFixed(1)}%
          </span>
        )}
      </div>
      {typeof meter === "number" && (
        <div
          className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-elevated"
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(meter)}
        >
          <div
            className={cn("h-full rounded-full transition-[width] duration-1000 ease-linear", bar)}
            style={{ width: `${Math.max(0, Math.min(100, meter))}%` }}
          />
        </div>
      )}
      {spark && spark.length > 1 && (
        <svg viewBox="0 0 100 22" preserveAspectRatio="none" className="mt-2 h-5 w-full">
          <polyline
            points={spark
              .map((v, i) => {
                const min = Math.min(...spark);
                const max = Math.max(...spark);
                const y = 20 - ((v - min) / (max - min || 1)) * 18;
                return `${(i / (spark.length - 1)) * 100},${y.toFixed(1)}`;
              })
              .join(" ")}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
            className={accent}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}
      {sub && <div className="mt-1.5 text-[11px] text-muted-foreground">{sub}</div>}
    </div>
  );
}
