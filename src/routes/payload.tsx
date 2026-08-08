import { createFileRoute } from "@tanstack/react-router";
import { Panel, DataRow, StatusBadge } from "@/components/aegis/primitives";
import {
  AuthorizationChain,
  PayloadAuthorizationDialog,
} from "@/components/aegis/payload-authorization";
import { useMission } from "@/lib/mission-store";
import { cn } from "@/lib/utils";
import { Lock, Package, ShieldCheck, Unlock } from "lucide-react";
import { evaluatePayloadEligibility } from "@/domain/payload/payload-rules";

export const Route = createFileRoute("/payload")({
  head: () => ({
    meta: [
      { title: "Payload Control — AegisDrone AI" },
      {
        name: "description",
        content:
          "Safety-first payload management with AI verification, geofence validation and mandatory operator authorization before release.",
      },
      { property: "og:title", content: "Payload Control — AegisDrone AI" },
      {
        property: "og:description",
        content: "Human-in-the-loop payload release workflow for autonomous drone delivery.",
      },
    ],
  }),
  component: PayloadPage,
});

function PayloadPage() {
  const { payloads, selectedTarget, resetAuth, authStageIndex } = useMission();

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-[28px] font-bold leading-tight">Payload Management</h1>
          <p className="text-[12px] text-muted-foreground">
            Release is gated by AI verification and mandatory operator authorization.
          </p>
        </div>
        <button
          onClick={resetAuth}
          className="rounded-sm border border-border px-3 py-1.5 text-[11px] font-semibold text-muted-foreground hover:border-primary/40 hover:text-primary"
        >
          Reset authorization chain
        </button>
      </div>

      <div className="grid gap-3 xl:grid-cols-[1.4fr_1fr]">
        <div className="grid gap-3 sm:grid-cols-2">
          {payloads.map((p) => {
            const released = p.status === "RELEASED";
            const eligibility = evaluatePayloadEligibility(selectedTarget, p, {
              locationVerified: authStageIndex >= 2,
              safetyValidated: authStageIndex >= 3,
              operatorAuthorized: authStageIndex >= 4,
            });
            return (
              <Panel
                key={p.id}
                title={p.name}
                eyebrow={p.type}
                action={
                  <StatusBadge
                    tone={released ? "success" : p.status === "READY" ? "warning" : "neutral"}
                  >
                    {p.status}
                  </StatusBadge>
                }
                bodyClassName="p-4 space-y-3"
              >
                <div className="flex items-center gap-3">
                  <div
                    className={cn(
                      "grid size-12 place-items-center rounded-sm border",
                      released
                        ? "border-success/40 bg-success/10 text-success"
                        : "border-warning/40 bg-warning/10 text-warning",
                    )}
                  >
                    <Package className="size-6" />
                  </div>
                  <div>
                    <div className="num text-[20px] font-semibold">{p.weightKg} kg</div>
                    <div className="text-[11px] text-muted-foreground">Gross payload mass</div>
                  </div>
                </div>
                <div>
                  <DataRow
                    label="Release mechanism"
                    value={
                      <span className="inline-flex items-center gap-1">
                        {p.mechanism === "LOCKED" ? (
                          <Lock className="size-3" />
                        ) : (
                          <Unlock className="size-3" />
                        )}
                        {p.mechanism}
                      </span>
                    }
                    tone={p.mechanism === "LOCKED" ? "success" : "warning"}
                  />
                  <DataRow label="Assigned target" value={p.target} />
                  <DataRow
                    label="Coordinates"
                    value={`${p.lat.toFixed(4)}° N, ${p.lng.toFixed(4)}° E`}
                    tone="primary"
                  />
                  <DataRow
                    label="AI recommendation"
                    value={
                      p.id === "PL-01" && eligibility.eligibleForAuthorization
                        ? "AUTHORIZED CONDITION MET"
                        : "HOLD"
                    }
                    tone={p.id === "PL-01" ? "success" : "warning"}
                  />
                  <DataRow
                    label="Operator"
                    value={released ? "AUTHORIZED" : "PENDING"}
                    tone={released ? "success" : "warning"}
                  />
                </div>
                {p.id === "PL-01" && <PayloadAuthorizationDialog full />}
              </Panel>
            );
          })}
        </div>

        <div className="grid gap-3 content-start">
          <Panel
            title="AUTHORIZATION WORKFLOW"
            eyebrow="Human-in-the-loop"
            action={<ShieldCheck className="size-4 text-primary" />}
            bodyClassName="p-4"
          >
            <AuthorizationChain />
          </Panel>
          <Panel title="SAFETY INTERLOCKS" eyebrow="Pre-release checks" bodyClassName="p-4">
            <DataRow label="Drop altitude" value="32 m AGL" tone="success" />
            <DataRow label="Ground clearance" value="CLEAR" tone="success" />
            <DataRow label="Wind at drop" value="4.8 m/s" tone="success" />
            <DataRow label="Geofence compliance" value="INSIDE ZONE" tone="success" />
            <DataRow label="No-fly proximity" value="212 m" tone="success" />
            <DataRow label="Servo self-test" value="PASSED" tone="success" />
          </Panel>
        </div>
      </div>
    </div>
  );
}
