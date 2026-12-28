import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Presentation, X } from "lucide-react";
import { useMission } from "@/lib/mission-store";
import { useAuth } from "@/lib/auth-context";
import { useViewSettings } from "@/lib/view-settings";
import { alertService } from "@/services/api/alert-service";
import {
  findRescueAlert,
  isPersistedAlert,
  openRescueTargets,
} from "@/domain/mission/rescue-workflow";
import {
  PRESENT_DETECT_EVENT,
  PRESENT_DETECT_FAILED_EVENT,
  PRESENT_AUTOSTART_KEY,
  PRESENT_DETECTED_EVENT,
} from "@/lib/presenter-bus";
import { cn } from "@/lib/utils";

interface StepFacts {
  people: number;
  kitsKg: number;
}

const STEPS: { title: string; caption: (facts: StepFacts) => string }[] = [
  {
    title: "Mission briefing",
    caption: () =>
      "Two drones work as a team. Scout AEGIS-D01 flies the search route, its camera sweeping the ground ahead; courier AEGIS-D02 waits at base with the rescue kits.",
  },
  {
    title: "AI scans the drone video",
    caption: () =>
      "The scout's video is analysed frame by frame by an on-device YOLOv10 model, inside the browser. It turns every person it sees into a GPS position. No internet or cloud GPU is needed.",
  },
  {
    title: "Needs assessment and human verification",
    caption: ({ people }) =>
      `The AI found ${people} ${people === 1 ? "person" : "people"} in the flood water and suggests what each needs. An operator confirms each one; low-confidence ones need a written reason.`,
  },
  {
    title: "Commander takes ownership",
    caption: () =>
      "Each rescue alert is acknowledged, assigned and moved into active response, most urgent first.",
  },
  {
    title: "Supply missions",
    caption: ({ people, kitsKg }) =>
      `Each person gets the kit the AI suggested: ${people} ${people === 1 ? "kit" : "kits"}, ${kitsKg} kg of the courier's 10 kg payload bay, so one sortie can reach everyone.`,
  },
  {
    title: "Human-in-the-loop authorization",
    caption: () =>
      "The commander approves every delivery. When AI confidence is below 90%, they must also write why it is justified. The server enforces it and logs it.",
  },
  {
    title: "Scout hands off to the courier",
    caption: () =>
      "Courier AEGIS-D02 loads the kits and flies the shortest route through every GPS drop point, releasing each kit from 15 m. Ground responders see its ETA on their phones.",
  },
  {
    title: "Delivery confirmed",
    caption: ({ people }) =>
      `Kits dropped to ${people === 1 ? "the person" : `all ${people} people`}. The courier flies home for the next sortie while the scout keeps searching.`,
  },
  {
    title: "Audit trail",
    caption: () =>
      "Every decision, including each written justification, is recorded with who made it and when, and can be exported as a mission report.",
  },
];

const UNIT_KG = { food: 2, medicine: 1.5, rescue_kit: 3 } as const;

const REVIEWED_KEY = "aegis.workflow.reviewed";

class Cancelled extends Error {}

interface PresenterState {
  running: boolean;
  /** Why the guided demo cannot start for this user, if it cannot. */
  unavailableReason: string | undefined;
  start: () => void;
  stop: () => void;
}

const PresenterContext = createContext<PresenterState | null>(null);

export function usePresenter() {
  const value = useContext(PresenterContext);
  if (!value) throw new Error("usePresenter must be used inside PresenterProvider");
  return value;
}

/**
 * One-click guided demo. It drives the real rescue flow (real AI inference, real API calls,
 * real server-side authorization) across the pages, with a caption for each stage.
 */
export function PresenterProvider({ children }: { children: ReactNode }) {
  const mission = useMission();
  const { user } = useAuth();
  const { presenting, setPresenting } = useViewSettings();
  const navigate = useNavigate();
  // Present switches presentation mode on; closing the demo switches it back off, unless the
  // presenter had already turned it on themselves.
  const turnedOnPresenting = useRef(false);
  const presentingRef = useRef(presenting);
  presentingRef.current = presenting;
  const missionRef = useRef(mission);
  missionRef.current = mission;
  const runId = useRef(0);
  const [running, setRunning] = useState(false);
  const [step, setStep] = useState(0);
  const [message, setMessage] = useState<string>();
  const [finished, setFinished] = useState(false);
  const [facts, setFacts] = useState<StepFacts>({ people: 1, kitsKg: 3 });

  const unavailableReason = !mission.demoMode
    ? "The guided demo runs only in demo mode."
    : user?.role !== "commander"
      ? "Sign in as the commander to run the guided demo (it authorizes a delivery)."
      : undefined;

  const stop = useCallback(() => {
    runId.current += 1;
    setRunning(false);
    setFinished(false);
    setMessage(undefined);
    if (turnedOnPresenting.current) {
      turnedOnPresenting.current = false;
      setPresenting(false);
    }
  }, [setPresenting]);

  const start = useCallback(() => {
    if (unavailableReason || !user) return;
    if (!presentingRef.current) {
      turnedOnPresenting.current = true;
      setPresenting(true);
    }
    const id = ++runId.current;
    const alive = () => {
      if (runId.current !== id) throw new Cancelled();
    };
    const wait = async (ms: number) => {
      await new Promise((resolve) => window.setTimeout(resolve, ms));
      alive();
    };
    const waitFor = async <T,>(read: () => T | undefined, timeoutMs: number, what: string) => {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        alive();
        const value = read();
        if (value !== undefined) return value;
        if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}.`);
        await wait(400);
      }
    };
    const show = (index: number) => {
      alive();
      setStep(index);
    };

    setRunning(true);
    setFinished(false);
    setMessage(undefined);

    void (async () => {
      try {
        show(0);
        await missionRef.current.resetDemo();
        window.sessionStorage.removeItem(REVIEWED_KEY);
        await navigate({ to: "/navigation" });
        await wait(8000);

        show(1);
        await navigate({ to: "/detection" });
        await wait(1200);
        const detected = new Promise<number>((resolve) => {
          window.addEventListener(
            PRESENT_DETECTED_EVENT,
            (event) => resolve(Number((event as CustomEvent).detail?.count ?? 1)),
            { once: true },
          );
          window.addEventListener(PRESENT_DETECT_FAILED_EVENT, () => resolve(0), { once: true });
        });
        window.dispatchEvent(new Event(PRESENT_DETECT_EVENT));
        const found = await Promise.race([
          detected,
          new Promise<number>((resolve) => window.setTimeout(() => resolve(0), 90_000)),
        ]);
        alive();
        if (!found)
          throw new Error("The AI model could not find anyone in the flood video on this device.");
        setFacts((current) => ({ ...current, people: found }));

        show(2);
        // Count only people still waiting: a finished rescue must not stand in for a new one.
        await waitFor(
          () =>
            openRescueTargets(missionRef.current.verifiedRescueTargets).length >= found
              ? true
              : undefined,
          30_000,
          "the confirmed people",
        );
        await wait(2500);
        const targets = openRescueTargets(missionRef.current.verifiedRescueTargets);
        const kitsKg = targets.reduce(
          (sum, t) => sum + UNIT_KG[t.assessment?.payloadKind ?? "medicine"],
          0,
        );
        setFacts({ people: targets.length, kitsKg });

        show(3);
        await navigate({ to: "/alerts", search: { target: targets[0]!.id } });
        for (const [index, target] of targets.entries()) {
          const pace = index === 0 ? 1300 : 500;
          const alert = await waitFor(
            () => {
              const match = findRescueAlert(missionRef.current.alerts, target);
              if (match && isPersistedAlert(match)) return match;
              void missionRef.current.hydrateRescueWorkflow().catch(() => undefined);
              return undefined;
            },
            20_000,
            `the rescue alert for ${target.id}`,
          );
          await wait(pace);
          await alertService.acknowledge(alert.id);
          await missionRef.current.hydrateRescueWorkflow();
          await wait(pace);
          await alertService.assign(alert.id, user.id);
          await missionRef.current.hydrateRescueWorkflow();
          await wait(pace);
          await alertService.start(alert.id);
          await missionRef.current.hydrateRescueWorkflow();
        }
        await wait(1500);

        show(4);
        for (const target of targets) {
          await missionRef.current.createRescueSupplyMission(
            target.id,
            target.assessment?.payloadKind ?? "medicine",
            1,
          );
          await wait(900);
        }
        await wait(2500);

        show(5);
        for (const target of targets) {
          const latest =
            missionRef.current.verifiedRescueTargets.find((t) => t.id === target.id) ?? target;
          await missionRef.current.authorizeRescueDelivery(
            target.id,
            latest.confidence < 90
              ? `${target.id} is visibly stranded in flood water on the drone video; confidence is lower only because the view is distant and partly blocked.`
              : undefined,
          );
          await wait(1200);
        }
        await wait(2500);

        show(6);
        for (const target of targets) {
          await missionRef.current.dispatchRescueDelivery(target.id);
          await wait(400);
        }
        await navigate({ to: "/dashboard" });
        await wait(800);

        if (missionRef.current.fleet?.available) {
          // The courier flies on the server and drops each kit itself; watch it happen.
          const ids = new Set(targets.map((t) => t.id));
          await waitFor(
            () => {
              const mine = missionRef.current.verifiedRescueTargets.filter((t) => ids.has(t.id));
              return mine.length === ids.size && mine.every((t) => t.status === "DELIVERED")
                ? true
                : undefined;
            },
            180_000,
            "the courier drone to deliver every kit",
          );
          // Both drones on one page: the courier flying home, the drops it made, the scout searching.
          show(7);
          await navigate({ to: "/drones" });
          await wait(6000);
        } else {
          await wait(6000);
          show(7);
          for (const target of targets) {
            await missionRef.current.completeRescueDelivery(target.id);
            await wait(1200);
          }
          await wait(4500);
        }

        show(8);
        await navigate({ to: "/history" });
        await wait(7000);
        setFinished(true);
      } catch (error) {
        if (error instanceof Cancelled) return;
        setMessage(error instanceof Error ? error.message : "The guided demo stopped.");
      }
    })();
  }, [navigate, setPresenting, unavailableReason, user]);

  // Leaving the console (logout) cancels a running demo.
  useEffect(() => () => void (runId.current += 1), []);

  // Arriving from the landing page's "Start guided demo".
  useEffect(() => {
    if (unavailableReason || !user) return;
    if (window.sessionStorage.getItem(PRESENT_AUTOSTART_KEY) !== "1") return;
    window.sessionStorage.removeItem(PRESENT_AUTOSTART_KEY);
    start();
  }, [start, unavailableReason, user]);

  return (
    <PresenterContext.Provider value={{ running, unavailableReason, start, stop }}>
      {children}
      {running && (
        <PresenterCaption
          step={step}
          message={message}
          finished={finished}
          facts={facts}
          onClose={stop}
          onReplay={() => start()}
        />
      )}
    </PresenterContext.Provider>
  );
}

function PresenterCaption({
  step,
  message,
  finished,
  facts,
  onClose,
  onReplay,
}: {
  step: number;
  facts: StepFacts;
  message: string | undefined;
  finished: boolean;
  onClose: () => void;
  onReplay: () => void;
}) {
  const current = STEPS[step]!;
  const onFlightView = useRouterState({
    select: (state) => state.location.pathname === "/navigation",
  });
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "pointer-events-auto fixed z-[60] rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-float)]",
        // The flight view keeps the drone in the middle and its instruments along the bottom.
        onFlightView
          ? "left-4 top-20 w-[min(24rem,calc(100vw-2rem))]"
          : "bottom-4 left-1/2 w-[min(38rem,calc(100vw-2rem))] -translate-x-1/2",
      )}
    >
      <div className="flex items-start gap-3">
        <div className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
          <Presentation className="size-5" />
        </div>
        <div key={step} className="animate-enter min-w-0 flex-1">
          <div className="text-xs font-semibold text-primary">
            Guided demo · step {step + 1} of {STEPS.length}
          </div>
          <div className="text-lg font-bold leading-snug">
            {finished ? "That's the full rescue, end to end" : current.title}
          </div>
          <p className="text-sm text-muted-foreground">
            {message ? (
              <span className="text-destructive">{message}</span>
            ) : finished ? (
              "Detection, human verification, authorization, delivery and audit: all real, in under two minutes."
            ) : (
              current.caption(facts)
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Stop guided demo"
          className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-elevated hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      </div>
      <div className="mt-3 flex items-center gap-1">
        {STEPS.map((s, i) => (
          <span
            key={s.title}
            className={cn(
              "h-1 flex-1 rounded-full transition-colors duration-500",
              i < step || finished ? "bg-success" : i === step ? "bg-primary" : "bg-elevated",
            )}
          />
        ))}
        {(finished || message) && (
          <button
            type="button"
            onClick={onReplay}
            className="ml-3 h-8 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
          >
            Run again
          </button>
        )}
      </div>
    </div>
  );
}

/** "Present" button: runs the guided demo in presentation mode. */
export function PresentButton({ className }: { className?: string }) {
  const { running, unavailableReason, start } = usePresenter();
  if (unavailableReason) return null;
  return (
    <button
      type="button"
      onClick={start}
      disabled={running}
      title="Run the whole rescue automatically, with captions"
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-md border border-primary/40 px-3 py-1 font-semibold text-primary transition-colors hover:bg-primary/10 disabled:opacity-50",
        className,
      )}
    >
      <Presentation className="size-4" /> {running ? "Presenting…" : "Present"}
    </button>
  );
}
