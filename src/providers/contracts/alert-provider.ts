import type { AlertItem } from "@/lib/mission-types";

export interface AlertProvider {
  readonly mode: "demo" | "live";
  create(): Omit<AlertItem, "id" | "time" | "mission">;
}
