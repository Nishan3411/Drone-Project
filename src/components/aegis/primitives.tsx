import { cn, humanize, sentenceCase } from "@/lib/utils";
import type { ReactNode } from "react";

type Tone = "primary" | "success" | "warning" | "critical" | "neutral" | "secondary";

const toneClass: Record<Tone, string> = {
  primary: "text-primary border-primary/35 bg-primary/10",
  secondary: "text-secondary border-secondary/35 bg-secondary/10",
  success: "text-success border-success/35 bg-success/10",
  warning: "text-warning border-warning/35 bg-warning/10",
  critical: "text-destructive border-destructive/40 bg-destructive/10",
  neutral: "text-muted-foreground border-border bg-elevated/60",
};

/** Small status label. Status codes are shown in plain words ("IN_PROGRESS" -> "In progress"). */
export function StatusBadge({
  tone = "neutral",
  children,
  icon,
  pulse,
  className,
}: {
  tone?: Tone | undefined;
  children: ReactNode;
  icon?: ReactNode | undefined;
  pulse?: boolean | undefined;
  className?: string | undefined;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium",
        toneClass[tone],
        className,
      )}
    >
      {icon}
      {pulse && (
        <span
          className="inline-block size-1.5 rounded-full bg-current animate-[pulse-live_2.4s_ease-in-out_infinite]"
          aria-hidden
        />
      )}
      {typeof children === "string" ? humanize(children) : children}
    </span>
  );
}

export function Panel({
  title,
  action,
  children,
  className,
  bodyClassName,
  eyebrow,
}: {
  title?: ReactNode | undefined;
  eyebrow?: ReactNode | undefined;
  action?: ReactNode | undefined;
  children: ReactNode;
  className?: string | undefined;
  bodyClassName?: string | undefined;
}) {
  return (
    <section className={cn("panel flex min-h-0 flex-col overflow-hidden", className)}>
      {(title || action) && (
        <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3">
          <div className="min-w-0">
            {eyebrow && <div className="label-xs">{eyebrow}</div>}
            <h2 className="truncate text-base font-semibold text-foreground">
              {typeof title === "string" ? sentenceCase(title) : title}
            </h2>
          </div>
          {action}
        </header>
      )}
      <div className={cn("min-h-0 flex-1", bodyClassName ?? "p-4")}>{children}</div>
    </section>
  );
}

export function DataRow({
  label,
  value,
  tone,
}: {
  label: string;
  value: ReactNode;
  tone?: "default" | "primary" | "success" | "warning" | "critical" | undefined;
}) {
  // Blue is reserved for things you can click, so "primary" values read as plain emphasis.
  const toneText =
    tone === "success"
      ? "text-success"
      : tone === "warning"
        ? "text-warning"
        : tone === "critical"
          ? "text-destructive"
          : "text-foreground";
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border/60 py-1.5 last:border-0">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className={cn("num text-xs font-semibold", toneText)}>{value}</span>
    </div>
  );
}

/** A thin fill bar, e.g. how full the courier's kit bay is. `value` is a percentage. */
export function Meter({ value, className }: { value: number; className?: string | undefined }) {
  return (
    <span className="block h-1.5 overflow-hidden rounded-full bg-elevated">
      <span
        className={cn("block h-full rounded-full transition-[width] duration-500", className)}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </span>
  );
}
