import { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { AUTH_STAGES, useMission } from "@/lib/mission-store";
import { CheckCircle2, CircleDot, Circle, KeyRound, PackageCheck, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { DataRow, StatusBadge } from "./primitives";
import { evaluatePayloadEligibility } from "@/domain/payload/payload-rules";

export function AuthorizationChain({ compact }: { compact?: boolean | undefined }) {
  const { authStageIndex } = useMission();
  return (
    <ol className="space-y-2">
      {AUTH_STAGES.map((stage, i) => {
        const done = i < authStageIndex;
        const current = i === authStageIndex;
        return (
          <li key={stage.key} className="flex items-start gap-2.5">
            <div className="flex flex-col items-center">
              {done ? (
                <CheckCircle2 className="size-4 text-success" />
              ) : current ? (
                <CircleDot className="size-4 text-primary animate-[pulse-live_2.4s_ease-in-out_infinite]" />
              ) : (
                <Circle className="size-4 text-muted-foreground/50" />
              )}
              {i < AUTH_STAGES.length - 1 && (
                <span
                  className={cn(
                    "mt-0.5 h-5 w-px",
                    done ? "bg-success/50" : "bg-border",
                    compact && "h-3",
                  )}
                />
              )}
            </div>
            <div className="-mt-0.5">
              <div
                className={cn(
                  "text-[12px] font-semibold",
                  done ? "text-success" : current ? "text-primary" : "text-muted-foreground",
                )}
              >
                {stage.label}
              </div>
              {!compact && <div className="text-[11px] text-muted-foreground">{stage.detail}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function PayloadAuthorizationDialog({ full }: { full?: boolean | undefined }) {
  const { selectedTarget, payloads, authorizePayload, authStageIndex } = useMission();
  const [confirmed, setConfirmed] = useState(false);
  const payload = payloads[0];
  const released = payload?.status === "RELEASED";
  const eligibility = evaluatePayloadEligibility(selectedTarget, payload, {
    locationVerified: authStageIndex >= 2,
    safetyValidated: authStageIndex >= 3,
    operatorAuthorized: confirmed,
  });
  const eligible = eligibility.eligibleForAuthorization;

  return (
    <AlertDialog onOpenChange={() => setConfirmed(false)}>
      <AlertDialogTrigger asChild>
        <button
          disabled={!eligible}
          className={cn(
            "flex w-full items-center justify-center gap-2 rounded-sm border px-4 py-2.5 text-[12px] font-bold uppercase tracking-[0.14em] transition-all",
            eligible
              ? "border-warning/50 bg-warning/12 text-warning hover:bg-warning/20 hover:shadow-[0_0_20px_-6px_currentColor]"
              : "cursor-not-allowed border-border bg-elevated/50 text-muted-foreground",
            full && "py-3",
          )}
        >
          <KeyRound className="size-4" />
          {released ? "Payload Delivered" : "Authorize Payload"}
        </button>
      </AlertDialogTrigger>
      <AlertDialogContent className="max-w-lg border-warning/30 bg-card">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2 font-display">
            <ShieldCheck className="size-5 text-warning" />
            Payload Release Authorization
          </AlertDialogTitle>
          <AlertDialogDescription className="text-[12px]">
            Human-in-the-loop confirmation is mandatory. Review the mission facts below before
            releasing the payload.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="rounded-sm border border-border bg-elevated/50 p-3">
          <DataRow label="Target" value={`${selectedTarget?.label} · ${selectedTarget?.id}`} />
          <DataRow
            label="Coordinates"
            value={`${selectedTarget?.lat.toFixed(4)}° N, ${selectedTarget?.lng.toFixed(4)}° E`}
            tone="primary"
          />
          <DataRow label="Payload" value={payload?.name ?? "—"} />
          <DataRow
            label="AI confidence"
            value={`${selectedTarget?.confidence.toFixed(1)}%`}
            tone="success"
          />
          <DataRow
            label="Authorization"
            value={authStageIndex >= 4 ? "GRANTED" : "PENDING OPERATOR"}
            tone="warning"
          />
        </div>

        <label className="flex cursor-pointer items-start gap-2 rounded-sm border border-warning/30 bg-warning/8 px-3 py-2.5 text-[12px]">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            className="mt-0.5 size-3.5 accent-[oklch(0.769_0.163_70.1)]"
          />
          <span>
            I confirm the drop zone is clear and I accept operational responsibility for this
            release.
          </span>
        </label>

        <AlertDialogFooter>
          <AlertDialogCancel className="text-[12px]">Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={!eligibility.eligibleForRelease}
            onClick={authorizePayload}
            className="gap-2 bg-warning text-[12px] font-bold uppercase tracking-widest text-warning-foreground hover:bg-warning/90"
          >
            <PackageCheck className="size-4" /> Release Payload
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function ConfirmAction({
  label,
  title,
  description,
  onConfirm,
  tone = "critical",
  icon,
}: {
  label: string;
  title: string;
  description: string;
  onConfirm: () => void;
  tone?: "critical" | "warning" | undefined;
  icon?: React.ReactNode | undefined;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <button
          className={cn(
            "flex w-full items-center justify-center gap-2 rounded-sm border px-3 py-2 text-[11px] font-bold uppercase tracking-[0.14em] transition-colors",
            tone === "critical"
              ? "border-destructive/50 bg-destructive/12 text-destructive hover:bg-destructive/20"
              : "border-warning/50 bg-warning/10 text-warning hover:bg-warning/20",
          )}
        >
          {icon}
          {label}
        </button>
      </AlertDialogTrigger>
      <AlertDialogContent className="border-destructive/30 bg-card">
        <AlertDialogHeader>
          <AlertDialogTitle className="font-display">{title}</AlertDialogTitle>
          <AlertDialogDescription className="text-[12px]">{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="text-[12px]">Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={onConfirm}
            className="bg-destructive text-[12px] font-bold uppercase tracking-widest text-destructive-foreground hover:bg-destructive/90"
          >
            Confirm
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function AuthorizationBadge() {
  const { authStageIndex } = useMission();
  return (
    <StatusBadge tone={authStageIndex >= 5 ? "success" : "warning"}>
      {authStageIndex >= 5 ? "Released" : "Pending Operator"}
    </StatusBadge>
  );
}
