import { useSyncExternalStore } from "react";
import { rescueDetectionConfig } from "@/features/rescue-detection/config";

/** Operator preferences that change how this console behaves. Saved in the browser. */
export interface OperatorSettings {
  /** Percent. Detections below this need manual inspection before they can be confirmed. */
  confidenceThreshold: number;
  /** Play a tone when a HIGH or CRITICAL detection alert is raised. */
  audioAlerts: boolean;
  /** Metres. Mission-planner ceiling for new waypoints (the server hard limit is 120 m). */
  maxAltitude: number;
  /** Raise a return-to-home alert when the battery reserve falls below four minutes. */
  autoReturnHome: boolean;
}

export const SERVER_MAX_ALTITUDE_M = 120;
/** Below this the model output is discarded entirely, so the threshold cannot go lower. */
export const MIN_CONFIDENCE_THRESHOLD = Math.ceil(
  rescueDetectionConfig.reviewConfidenceThreshold * 100,
);

const KEY = "aeroguard.operator-settings";
export const DEFAULT_OPERATOR_SETTINGS: OperatorSettings = {
  confidenceThreshold: Math.round(rescueDetectionConfig.confidenceThreshold * 100),
  audioAlerts: true,
  maxAltitude: SERVER_MAX_ALTITUDE_M,
  autoReturnHome: true,
};

const clamp = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;

function load(): OperatorSettings {
  if (typeof window === "undefined") return DEFAULT_OPERATOR_SETTINGS;
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Partial<OperatorSettings>;
    const d = DEFAULT_OPERATOR_SETTINGS;
    return {
      confidenceThreshold: clamp(
        raw.confidenceThreshold,
        MIN_CONFIDENCE_THRESHOLD,
        99,
        d.confidenceThreshold,
      ),
      audioAlerts: typeof raw.audioAlerts === "boolean" ? raw.audioAlerts : d.audioAlerts,
      maxAltitude: clamp(raw.maxAltitude, 20, SERVER_MAX_ALTITUDE_M, d.maxAltitude),
      autoReturnHome:
        typeof raw.autoReturnHome === "boolean" ? raw.autoReturnHome : d.autoReturnHome,
    };
  } catch {
    return DEFAULT_OPERATOR_SETTINGS;
  }
}

let current: OperatorSettings | null = null;
const listeners = new Set<() => void>();

/** Current settings, for non-React code such as the detector. */
export function readOperatorSettings(): OperatorSettings {
  current ??= load();
  return current;
}

export function updateOperatorSettings(patch: Partial<OperatorSettings>) {
  current = { ...readOperatorSettings(), ...patch };
  window.localStorage.setItem(KEY, JSON.stringify(current));
  listeners.forEach((listener) => listener());
}

export function resetOperatorSettings() {
  updateOperatorSettings(DEFAULT_OPERATOR_SETTINGS);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useOperatorSettings() {
  return useSyncExternalStore(subscribe, readOperatorSettings, () => DEFAULT_OPERATOR_SETTINGS);
}
