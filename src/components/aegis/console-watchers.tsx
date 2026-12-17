import { useEffect, useRef } from "react";
import { batteryIntelligence, useMission } from "@/lib/mission-store";
import { useOperatorSettings } from "@/lib/operator-settings";

let audioContext: AudioContext | null = null;

/** Two short beeps. Browsers only allow sound after the user has clicked the page once. */
function playAlertTone() {
  try {
    audioContext ??= new AudioContext();
    const ctx = audioContext;
    [0, 0.22].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.12, ctx.currentTime + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + offset + 0.16);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + offset);
      osc.stop(ctx.currentTime + offset + 0.18);
    });
  } catch {
    // No audio device or autoplay blocked: alerts are still shown visually.
  }
}

/**
 * Background behaviours driven by Settings: a tone for new high-severity detection alerts, and a
 * return-to-home alert when the battery reserve runs low. Renders nothing.
 */
export function ConsoleWatchers() {
  const { alerts, telemetry, pushAlert } = useMission();
  const { audioAlerts, autoReturnHome } = useOperatorSettings();
  const seenAlerts = useRef<Set<string> | null>(null);
  const rthRaised = useRef(false);

  useEffect(() => {
    // The first pass only records what already exists, so opening a page never beeps.
    if (!seenAlerts.current) {
      seenAlerts.current = new Set(alerts.map((a) => a.id));
      return;
    }
    const fresh = alerts.filter((a) => !seenAlerts.current!.has(a.id));
    fresh.forEach((a) => seenAlerts.current!.add(a.id));
    const urgent = fresh.some(
      (a) => a.category === "Detection" && (a.severity === "HIGH" || a.severity === "CRITICAL"),
    );
    if (urgent && audioAlerts) playAlertTone();
  }, [alerts, audioAlerts]);

  const lowReserve = !batteryIntelligence(telemetry.battery, telemetry.distanceHome).safe;
  useEffect(() => {
    if (!lowReserve) {
      rthRaised.current = false;
      return;
    }
    if (!autoReturnHome || rthRaised.current) return;
    rthRaised.current = true;
    pushAlert({
      severity: "CRITICAL",
      title: "AUTO RETURN-TO-HOME ADVISED",
      message: "Battery reserve is below four minutes. Return to home now.",
      category: "System",
      coords: "—",
      status: "CREATED",
    });
  }, [autoReturnHome, lowReserve, pushAlert]);

  return null;
}
