import { createFileRoute } from "@tanstack/react-router";
import { Panel, DataRow, StatusBadge } from "@/components/aegis/primitives";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { useMission } from "@/lib/mission-store";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { adminService, type AdminUser, type AuditEvent } from "@/services/api/admin-service";
import { authService } from "@/services/api/auth-service";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "System Settings — AegisDrone AI" },
      {
        name: "description",
        content:
          "Configure detection thresholds, autonomy limits, failsafe behaviour and operator identity for the drone mission platform.",
      },
      { property: "og:title", content: "System Settings — AegisDrone AI" },
      {
        property: "og:description",
        content: "Tune AI thresholds, autonomy limits and failsafe policy for drone operations.",
      },
    ],
  }),
  component: SettingsPage,
});

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border/60 py-3 last:border-0">
      <div className="min-w-0">
        <div className="text-[12px] font-semibold">{label}</div>
        <div className="text-[11px] text-muted-foreground">{hint}</div>
      </div>
      <div className="shrink-0 pt-0.5">{children}</div>
    </div>
  );
}

function SettingsPage() {
  const { user: authenticatedUser } = useAuth();
  const { demoMode, setDemoMode, cloudConnected, setCloudConnected, drone, operator } =
    useMission();
  const [threshold, setThreshold] = useState([88]);
  const [maxAlt, setMaxAlt] = useState([120]);
  const [autoRth, setAutoRth] = useState(true);
  const [requireAuth, setRequireAuth] = useState(true);
  const [audio, setAudio] = useState(true);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [audits, setAudits] = useState<AuditEvent[]>([]);
  const [adminError, setAdminError] = useState<string>();
  const [verificationCode, setVerificationCode] = useState("");
  const [verificationMessage, setVerificationMessage] = useState<string>();
  const isAdmin = authenticatedUser?.role === "admin";

  useEffect(() => {
    if (!isAdmin) return;
    const refresh = () =>
      Promise.all([adminService.users(), adminService.audits()])
        .then(([nextUsers, nextAudits]) => {
          setUsers(nextUsers);
          setAudits(nextAudits);
        })
        .catch((error: unknown) =>
          setAdminError(error instanceof Error ? error.message : "Unable to load administration"),
        );
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5_000);
    return () => window.clearInterval(timer);
  }, [isAdmin]);

  const updateUser = async (next: AdminUser) => {
    try {
      await adminService.updateUser(next);
      setUsers((current) => current.map((item) => (item.id === next.id ? next : item)));
    } catch (error) {
      setAdminError(error instanceof Error ? error.message : "Unable to update user");
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <h1 className="font-display text-[28px] font-bold leading-tight">System Settings</h1>
        <p className="text-[12px] text-muted-foreground">
          Autonomy policy, AI thresholds and failsafe configuration for {drone.id}.
        </p>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title="AI DETECTION" eyebrow="Inference policy" bodyClassName="px-4 py-1">
          <Row
            label={`Confidence threshold — ${threshold[0]}%`}
            hint="Minimum confidence before a track becomes authorization-eligible."
          >
            <Slider
              value={threshold}
              onValueChange={setThreshold}
              min={50}
              max={99}
              step={1}
              className="w-[160px]"
            />
          </Row>
          <Row label="Audio alerts" hint="Play a tone when a HIGH severity detection is raised.">
            <Switch checked={audio} onCheckedChange={setAudio} />
          </Row>
          <Row label="Edge inference" hint="Run detection onboard when the cloud link degrades.">
            <StatusBadge tone="success">ENABLED</StatusBadge>
          </Row>
        </Panel>

        <Panel title="FLIGHT ENVELOPE" eyebrow="Autonomy limits" bodyClassName="px-4 py-1">
          <Row
            label={`Maximum altitude — ${maxAlt[0]} m`}
            hint="Hard ceiling enforced by the flight controller."
          >
            <Slider
              value={maxAlt}
              onValueChange={setMaxAlt}
              min={40}
              max={200}
              step={5}
              className="w-[160px]"
            />
          </Row>
          <Row
            label="Auto return-to-home"
            hint="Trigger RTH when battery reserve drops below 4 min."
          >
            <Switch checked={autoRth} onCheckedChange={setAutoRth} />
          </Row>
          <Row
            label="Geofence enforcement"
            hint="Block commands that would exit the mission corridor."
          >
            <StatusBadge tone="success">STRICT</StatusBadge>
          </Row>
        </Panel>

        <Panel title="SAFETY & AUTHORIZATION" eyebrow="Human-in-the-loop" bodyClassName="px-4 py-1">
          <Row
            label="Require operator authorization"
            hint="Payload release always needs an explicit human confirmation."
          >
            <Switch checked={requireAuth} onCheckedChange={setRequireAuth} />
          </Row>
          <Row label="Cloud sync" hint="Stream telemetry and detections to the ground station.">
            <Switch checked={cloudConnected} onCheckedChange={setCloudConnected} />
          </Row>
          <Row
            label="Runtime data mode"
            hint="Configured by the backend environment; cannot be changed from the browser."
          >
            <Switch checked={demoMode} onCheckedChange={setDemoMode} disabled />
          </Row>
        </Panel>

        <Panel title="OPERATOR PROFILE" eyebrow="Session" bodyClassName="p-4">
          <DataRow label="Operator" value={operator.name} tone="primary" />
          <DataRow label="Role" value={operator.role} />
          <DataRow label="Operator ID" value={operator.id} />
          <DataRow label="Airframe" value={drone.id} />
          <DataRow label="Firmware" value="AEGIS-FC 4.2.1" />
          <DataRow label="Detector model" value="aegis-yolo-v8n · int8" />
          <DataRow label="Clearance" value="LEVEL 3 — PAYLOAD RELEASE" tone="success" />
          <div className="mt-4 border-t border-border pt-3">
            <div className="mb-2 text-xs font-semibold">Email verification</div>
            <div className="flex gap-2">
              <input
                aria-label="Email verification code"
                value={verificationCode}
                onChange={(event) => setVerificationCode(event.target.value)}
                placeholder="6-digit code"
                maxLength={6}
                className="min-w-0 flex-1 rounded-sm border border-border bg-background px-2 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() =>
                  void authService
                    .requestEmailVerification()
                    .then(() => setVerificationMessage("Verification code sent"))
                    .catch((error: unknown) =>
                      setVerificationMessage(
                        error instanceof Error ? error.message : "Email unavailable",
                      ),
                    )
                }
                className="rounded-sm border border-primary/40 px-2 text-xs text-primary"
              >
                Send code
              </button>
              <button
                type="button"
                disabled={verificationCode.length !== 6}
                onClick={() =>
                  void authService
                    .verifyEmail(verificationCode)
                    .then(() => setVerificationMessage("Email verified"))
                    .catch((error: unknown) =>
                      setVerificationMessage(
                        error instanceof Error ? error.message : "Verification failed",
                      ),
                    )
                }
                className="rounded-sm border border-success/40 px-2 text-xs text-success disabled:opacity-40"
              >
                Verify
              </button>
            </div>
            {verificationMessage && (
              <p className="mt-2 text-[11px] text-muted-foreground">{verificationMessage}</p>
            )}
          </div>
        </Panel>
      </div>
      {isAdmin && (
        <div className="grid gap-3 xl:grid-cols-2">
          <Panel title="USER ACCESS" eyebrow="Administrator" bodyClassName="overflow-auto p-3">
            {adminError && <p className="mb-2 text-xs text-destructive">{adminError}</p>}
            <div className="space-y-2">
              {users.map((account) => (
                <div
                  key={account.id}
                  className="grid grid-cols-[1fr_120px_110px] items-center gap-2 border-b border-border/60 pb-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{account.displayName}</div>
                    <div className="truncate text-muted-foreground">{account.email}</div>
                    <div className="mt-1 flex gap-1">
                      <StatusBadge tone={account.emailVerifiedAt ? "success" : "warning"}>
                        {account.emailVerifiedAt ? "EMAIL VERIFIED" : "EMAIL PENDING"}
                      </StatusBadge>
                      {account.status === "PENDING_APPROVAL" && (
                        <button
                          type="button"
                          onClick={() =>
                            void adminService
                              .updateUser({ ...account, status: "ACTIVE" }, "AG-2026-042")
                              .then(() =>
                                setUsers((current) =>
                                  current.map((item) =>
                                    item.id === account.id ? { ...item, status: "ACTIVE" } : item,
                                  ),
                                ),
                              )
                              .catch((error: unknown) =>
                                setAdminError(
                                  error instanceof Error ? error.message : "Approval failed",
                                ),
                              )
                          }
                          className="rounded-sm border border-success/40 px-2 text-[10px] font-bold text-success"
                        >
                          APPROVE + ASSIGN
                        </button>
                      )}
                    </div>
                  </div>
                  <select
                    aria-label={`Role for ${account.displayName}`}
                    value={account.role}
                    onChange={(event) =>
                      void updateUser({ ...account, role: event.target.value as AdminUser["role"] })
                    }
                    className="rounded-sm border border-border bg-background p-1.5"
                  >
                    <option value="observer">Observer</option>
                    <option value="operator">Operator</option>
                    <option value="commander">Commander</option>
                    <option value="admin">Administrator</option>
                  </select>
                  <select
                    aria-label={`Status for ${account.displayName}`}
                    value={account.status}
                    onChange={(event) =>
                      void updateUser({
                        ...account,
                        status: event.target.value as AdminUser["status"],
                      })
                    }
                    className="rounded-sm border border-border bg-background p-1.5"
                  >
                    <option value="PENDING_VERIFICATION">Pending verification</option>
                    <option value="PENDING_APPROVAL">Pending approval</option>
                    <option value="ACTIVE">Active</option>
                    <option value="DISABLED">Disabled</option>
                    <option value="LOCKED">Locked</option>
                  </select>
                </div>
              ))}
            </div>
          </Panel>
          <Panel
            title="AUDIT LOG"
            eyebrow="Latest durable events"
            bodyClassName="max-h-[360px] overflow-auto p-3"
          >
            <div className="space-y-2">
              {audits.map((event) => (
                <div key={event.id} className="border-b border-border/60 pb-2 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-primary">{event.action}</span>
                    <StatusBadge tone={event.result === "SUCCESS" ? "success" : "critical"}>
                      {event.result}
                    </StatusBadge>
                  </div>
                  <div className="mt-1 text-muted-foreground">
                    {event.role ?? "system"} · {event.userId ?? "anonymous"} ·{" "}
                    {new Date(event.occurredAt).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
