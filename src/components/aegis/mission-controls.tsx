import { useMission } from "@/lib/mission-store";
import { cn } from "@/lib/utils";
import { CloudOff, Cloud, Cpu, Hand, Home, OctagonX, Pause, Play, RotateCcw } from "lucide-react";
import { ConfirmAction } from "./confirm-action";
import { MISSION_STATE_LABEL, MISSION_STATE_TONE } from "./drone-status";
import { Panel, StatusBadge } from "./primitives";
import { commandService, type CommandType } from "@/services/api/command-service";

export function MissionControls({ className }: { className?: string | undefined }) {
  const { missionState, setMissionState, pushAlert, demoMode, mission } = useMission();

  const act = async (
    state: typeof missionState,
    title: string,
    message: string,
    commandType: CommandType,
  ) => {
    try {
      if (!demoMode) await commandService.submit(mission.id, commandType);
    } catch (error) {
      pushAlert({
        severity: "CRITICAL",
        title: "COMMAND REJECTED",
        message: error instanceof Error ? error.message : "Backend command failed",
        category: "System",
        coords: "23.0194° N, 72.5668° E",
        status: "CREATED",
      });
      return;
    }
    setMissionState(state);
    pushAlert({
      severity: state === "ABORTED" ? "CRITICAL" : "INFO",
      title,
      message,
      category: "System",
      coords: "23.0194° N, 72.5668° E",
      status: state === "ABORTED" ? "CREATED" : "RESOLVED",
    });
  };

  const btn =
    "flex items-center justify-center gap-1.5 rounded-sm border border-border bg-elevated/60 px-3 py-2 text-xs font-bold text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-40";

  return (
    <Panel
      title="Flight controls"
      eyebrow="Scout drone"
      className={className}
      action={
        <StatusBadge tone={MISSION_STATE_TONE[missionState]} pulse={missionState === "ACTIVE"}>
          <span>{MISSION_STATE_LABEL[missionState]}</span>
        </StatusBadge>
      }
      bodyClassName="p-3 space-y-2.5"
    >
      <div className="grid grid-cols-2 gap-2">
        <button
          className={btn}
          disabled={missionState === "ACTIVE"}
          onClick={() =>
            void act("ACTIVE", "MISSION RESUMED", "Autonomous flight engaged", "START")
          }
        >
          <Play className="size-3.5" />
          {missionState === "PAUSED" ? "Resume" : "Start"}
        </button>
        <button
          className={btn}
          disabled={missionState !== "ACTIVE"}
          onClick={() => void act("PAUSED", "MISSION PAUSED", "Drone holding position", "PAUSE")}
        >
          <Pause className="size-3.5" /> Pause
        </button>
        <ConfirmAction
          label="Return home"
          tone="warning"
          icon={<Home className="size-3.5" />}
          title="Initiate return-to-home?"
          description="The mission will stop and the aircraft will navigate to its configured home position."
          onConfirm={() => void act("RTH", "RETURN TO HOME", "RTH sequence engaged", "RTH")}
        />
        <ConfirmAction
          label="Manual override"
          tone="warning"
          icon={<Hand className="size-3.5" />}
          title="Engage manual override?"
          description="Autonomy will be suspended and the operator assumes direct flight control."
          onConfirm={() =>
            void act(
              "MANUAL",
              "MANUAL OVERRIDE",
              "Operator assumed direct control",
              "MANUAL_OVERRIDE",
            )
          }
        />
      </div>

      <div className="grid grid-cols-2 gap-2 border-t border-border pt-2.5">
        <ConfirmAction
          label="Abort mission"
          tone="warning"
          icon={<OctagonX className="size-4" />}
          title="Abort the active mission?"
          description="The mission will be marked aborted and the aircraft will enter its configured abort procedure."
          onConfirm={() =>
            void act("ABORTED", "MISSION ABORTED", "Operator aborted mission", "ABORT")
          }
        />
        <ConfirmAction
          label="Emergency stop"
          icon={<OctagonX className="size-4" />}
          title="Trigger an emergency stop?"
          description="Motors will cut and the airframe will execute a controlled emergency descent. This action cannot be undone."
          onConfirm={() =>
            void act(
              "ABORTED",
              "EMERGENCY STOP",
              "Operator triggered emergency stop",
              "EMERGENCY_STOP",
            )
          }
        />
      </div>

      {missionState === "ABORTED" && (
        <button
          className={btn + " w-full"}
          onClick={() =>
            void act("ACTIVE", "MISSION RESTORED", "Systems re-armed after abort", "START")
          }
        >
          <RotateCcw className="size-3.5" /> Reset mission state
        </button>
      )}
    </Panel>
  );
}

export function ConnectionStatus({ className }: { className?: string | undefined }) {
  const { cloudConnected, setCloudConnected } = useMission();
  return (
    <Panel
      title="Connection and on-board AI"
      eyebrow="Scout drone"
      className={className}
      action={
        <button
          onClick={() => setCloudConnected(!cloudConnected)}
          className="rounded-sm border border-border px-2 py-0.5 text-xs font-semibold text-muted-foreground hover:border-primary/40 hover:text-primary"
        >
          Simulate {cloudConnected ? "loss" : "restore"}
        </button>
      }
      bodyClassName="p-3 space-y-2"
    >
      <div
        className={cn(
          "flex items-center gap-2 rounded-sm border px-3 py-2 text-xs font-semibold",
          cloudConnected
            ? "border-success/30 bg-success/10 text-success"
            : "border-warning/40 bg-warning/10 text-warning",
        )}
      >
        {cloudConnected ? <Cloud className="size-4" /> : <CloudOff className="size-4" />}
        {cloudConnected ? "Cloud connected" : "Cloud connection lost"}
      </div>
      <div className="flex items-center gap-2 rounded-sm border border-primary/30 bg-primary/10 px-3 py-2 text-xs font-semibold text-primary">
        <Cpu className="size-4" /> On-device AI active: detection runs on board
      </div>
      <div className="grid grid-cols-3 gap-2">
        {["Local detection", "Navigation", "Mission safety"].map((s) => (
          <div key={s} className="rounded-sm border border-border bg-elevated/50 px-2 py-1.5">
            <div className="label-xs">{s}</div>
            <div className="text-xs font-semibold text-success">Active</div>
          </div>
        ))}
      </div>
      {!cloudConnected && (
        <p className="text-xs text-muted-foreground">
          Cloud sync queued locally. Detection, navigation and safety interlocks continue running on
          the onboard edge processor.
        </p>
      )}
    </Panel>
  );
}
