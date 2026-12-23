import { AlertOctagon, AlertTriangle, Info } from "lucide-react";
import type { Severity } from "@/lib/mission-types";

/** How each alert severity is shown: colour only where it means danger. */
export const severityMeta: Record<Severity, { tone: string; icon: typeof Info; label: string }> = {
  INFO: { tone: "text-muted-foreground", icon: Info, label: "Info" },
  WARNING: { tone: "text-warning", icon: AlertTriangle, label: "Warning" },
  HIGH: { tone: "text-warning", icon: AlertOctagon, label: "High" },
  CRITICAL: { tone: "text-destructive", icon: AlertOctagon, label: "Critical" },
};
