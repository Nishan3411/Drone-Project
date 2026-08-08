import type { Detection } from "@/lib/mission-types";

export interface DetectionProvider {
  readonly mode: "demo" | "live";
  next(current: Detection[]): Detection[];
}
