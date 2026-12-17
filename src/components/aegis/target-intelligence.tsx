import { useMission } from "@/lib/mission-store";
import { Link } from "@tanstack/react-router";
import { DataRow, Panel, StatusBadge } from "./primitives";
import { Brain, CheckCircle2, ShieldAlert, Target } from "lucide-react";
import { PayloadAuthorizationDialog } from "./payload-authorization";
import { evaluatePayloadEligibility } from "@/domain/payload/payload-rules";

const CHECKS = [
  "Target detected and classified",
  "Confidence threshold passed (≥ 90%)",
  "Target continuously tracked",
  "GPS position verified",
  "Inside authorized operation zone",
];

export function TargetIntelligence({ className }: { className?: string }) {
  const { selectedTarget, payloads, authStageIndex } = useMission();
  const released = payloads[0]?.status === "RELEASED";

  if (!selectedTarget) {
    return (
      <Panel title="TARGET INTELLIGENCE" eyebrow="AI Analysis" className={className}>
        <div className="grid h-full place-items-center text-center text-[12px] text-muted-foreground">
          <div>
            <Target className="mx-auto mb-2 size-6 opacity-50" />
            No target selected — awaiting detection lock
          </div>
        </div>
      </Panel>
    );
  }

  const eligibility = evaluatePayloadEligibility(selectedTarget, payloads[0], {
    locationVerified: authStageIndex >= 2,
    safetyValidated: authStageIndex >= 3,
    operatorAuthorized: authStageIndex >= 4,
  });

  return (
    <Panel
      title="TARGET INTELLIGENCE"
      eyebrow="AI Analysis"
      className={className}
      action={
        <div className="flex items-center gap-2">
          <Link
            to="/detection"
            className="rounded-sm border border-primary/40 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-primary hover:bg-primary/10"
          >
            Verify →
          </Link>
          <StatusBadge tone={selectedTarget.status === "TRACKING" ? "primary" : "warning"} pulse>
            {selectedTarget.status === "TRACKING" ? "Locked" : selectedTarget.status}
          </StatusBadge>
        </div>
      }
      bodyClassName="flex flex-col gap-3 overflow-y-auto p-4"
    >
      <div className="rounded-sm border border-primary/25 bg-primary/5 px-3 py-2.5">
        <div className="label-xs">Selected Target</div>
        <div className="flex items-baseline justify-between">
          <span className="font-display text-[20px] font-bold">{selectedTarget.label}</span>
          <span className="num text-[22px] font-semibold text-primary">
            {selectedTarget.confidence.toFixed(1)}%
          </span>
        </div>
        <div className="num mt-0.5 text-[11px] text-muted-foreground">
          AI confidence · {selectedTarget.id}
        </div>
      </div>

      <div>
        <DataRow label="Coordinates" value={`${selectedTarget.lat.toFixed(4)}° N`} tone="primary" />
        <DataRow label="" value={`${selectedTarget.lng.toFixed(4)}° E`} tone="primary" />
        <DataRow
          label="Priority"
          value={selectedTarget.priority}
          tone={selectedTarget.priority === "HIGH" ? "warning" : "default"}
        />
        <DataRow label="Detection ID" value={selectedTarget.id} />
        <DataRow label="First detected" value={selectedTarget.firstSeen} />
        <DataRow
          label="Tracking duration"
          value={`${Math.floor(selectedTarget.trackedSec / 60)}m ${selectedTarget.trackedSec % 60}s`}
        />
      </div>

      <div className="rounded-sm border border-border bg-elevated/50 p-3">
        <div className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-primary">
          <Brain className="size-4" /> AI DECISION
        </div>
        <ul className="space-y-1.5">
          {CHECKS.map((c) => (
            <li key={c} className="flex items-start gap-2 text-[12px] text-muted-foreground">
              <CheckCircle2 className="mt-px size-3.5 shrink-0 text-success" />
              <span>{c}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3 rounded-sm border border-success/30 bg-success/10 px-2.5 py-2">
          <div className="label-xs">Recommendation</div>
          <div className="text-[13px] font-semibold text-success">
            {eligibility.eligibleForAuthorization
              ? "PAYLOAD DELIVERY ELIGIBLE"
              : "HOLD — CRITERIA NOT MET"}
          </div>
        </div>
      </div>

      <div className="rounded-sm border border-warning/30 bg-warning/8 px-3 py-2.5">
        <div className="flex items-center gap-1.5 text-[12px] font-semibold text-warning">
          <ShieldAlert className="size-4" />
          {released
            ? "Payload released — drop confirmed"
            : authStageIndex >= 4
              ? "Operator authorization recorded"
              : "Awaiting Operator Authorization"}
        </div>
        <p className="mt-1 text-[11px] text-muted-foreground">
          AI assists the decision. Payload actions require human-in-the-loop authorization.
        </p>
      </div>

      <PayloadAuthorizationDialog />
    </Panel>
  );
}
