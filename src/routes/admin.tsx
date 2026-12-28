import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ClipboardList,
  HeartPulse,
  LogOut,
  Settings,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/lib/auth-context";
import {
  adminService,
  type AdminDetection,
  type AdminUser,
  type AuditEvent,
} from "@/services/api/admin-service";
import { openAuthenticatedSocket } from "@/services/socket/authenticated-socket";
import type { AlertItem } from "@/lib/mission-types";
import { missionService, type ApiMission } from "@/services/api/mission-service";

export const Route = createFileRoute("/admin")({ component: AdminDashboard });

function AdminDashboard() {
  const { user, logout } = useAuth();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [audits, setAudits] = useState<AuditEvent[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [missions, setMissions] = useState<ApiMission[]>([]);
  const [detections, setDetections] = useState<AdminDetection[]>([]);
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [message, setMessage] = useState("");
  const [verificationPreviewUrl, setVerificationPreviewUrl] = useState("");
  const [userFilter, setUserFilter] = useState<
    "ALL" | "ACTIVE" | "SUSPENDED" | "PENDING" | "UNASSIGNED"
  >("ALL");
  const [deleteTarget, setDeleteTarget] = useState<AdminUser | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const refresh = async () => {
    const [nextUsers, nextAudits, nextAlerts, nextMissions, nextDetections] = await Promise.all([
      adminService.users(),
      adminService.audits(),
      adminService.alerts(),
      missionService.list(),
      adminService.detections(),
    ]);
    setUsers(nextUsers);
    setAudits(nextAudits);
    setAlerts(nextAlerts);
    setMissions(nextMissions);
    setDetections(nextDetections);
  };
  useEffect(() => {
    void refresh().catch((e: unknown) =>
      setMessage(e instanceof Error ? e.message : "Unable to load administration"),
    );
    const { socket, close } = openAuthenticatedSocket();
    const update = () => void refresh().catch(() => undefined);
    socket.io.on("reconnect", update);
    socket.on("USER_DELETED", (event: { userId?: string }) => {
      if (event.userId)
        setUsers((current) => current.filter((account) => account.id !== event.userId));
    });
    for (const event of [
      "USER_CREATED",
      "USER_EMAIL_VERIFIED",
      "USER_ROLE_ASSIGNED",
      "USER_ACTIVATED",
      "USER_SUSPENDED",
      "ALERT_CREATED",
      "ALERT_ACKNOWLEDGED",
      "ALERT_ASSIGNED",
      "ALERT_IN_PROGRESS",
      "ALERT_ESCALATED",
      "ALERT_RESOLVED",
      "ALERT_CANCELLED",
      "MISSION_CREATED",
      "MISSION_ASSIGNED",
      "MISSION_PENDING",
      "MISSION_AUTHORIZED",
      "WAYPOINT_ADDED",
      "WAYPOINT_UPDATED",
      "WAYPOINT_DELETED",
      "ROUTE_UPDATED",
      "AI_DETECTION_CREATED",
      "AI_DETECTION_UPDATED",
      "AI_VERIFICATION_UPDATED",
    ])
      socket.on(event, update);
    return () => {
      close();
    };
  }, []);
  const counts = useMemo(
    () => ({
      total: users.length,
      active: users.filter((u) => u.status === "ACTIVE").length,
      "to approve": users.filter((u) => u.status === "EMAIL_VERIFIED").length,
      operators: users.filter((u) => u.role === "operator").length,
      observers: users.filter((u) => u.role === "observer").length,
      commanders: users.filter((u) => u.role === "commander").length,
    }),
    [users],
  );
  const filteredUsers = useMemo(
    () =>
      users.filter((account) => {
        if (userFilter === "ALL") return true;
        if (userFilter === "UNASSIGNED") return account.role === "unassigned";
        if (userFilter === "PENDING")
          return ["PENDING_EMAIL_VERIFICATION", "EMAIL_VERIFIED"].includes(account.status);
        return account.status === userFilter;
      }),
    [userFilter, users],
  );
  const createUser = async (event: React.FormEvent) => {
    event.preventDefault();
    setMessage("");
    setVerificationPreviewUrl("");
    try {
      const created = await adminService.createUser(form);
      setForm({ name: "", email: "", password: "" });
      setMessage(
        created.verificationPreviewUrl
          ? "Temporary local verification is ready. Open the link below."
          : created.emailSent
            ? "User created. Secure verification link sent by email."
            : "User created, but email delivery failed. Use Resend verification email.",
      );
      setVerificationPreviewUrl(created.verificationPreviewUrl ?? "");
      await refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Unable to create user");
    }
  };
  const assign = async (account: AdminUser, role: "operator" | "observer" | "commander") => {
    try {
      await adminService.updateUser({ ...account, role, status: "ACTIVE" });
      await refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Unable to activate user");
    }
  };
  const resend = async (account: AdminUser) => {
    setMessage("");
    setVerificationPreviewUrl("");
    try {
      const result = await adminService.resendVerification(account.id);
      setVerificationPreviewUrl(result.verificationPreviewUrl ?? "");
      setMessage(
        result.verificationPreviewUrl
          ? "Temporary local verification is ready. Open the link below."
          : `Verification email sent to ${account.email}.`,
      );
    } catch (e) {
      setMessage(e instanceof Error ? e.message : `Email delivery to ${account.email} failed.`);
    }
  };
  const suspend = async (account: AdminUser) => {
    if (account.role === "admin") return;
    try {
      await adminService.updateUser({
        ...account,
        role: account.role === "unassigned" ? "observer" : account.role,
        status: "SUSPENDED",
      });
      await refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Unable to suspend user");
    }
  };
  const deleteSuspendedUser = async () => {
    if (!deleteTarget || deleteConfirmation !== "DELETE") return;
    setDeleting(true);
    setMessage("");
    try {
      await adminService.deleteSuspendedUser(deleteTarget.id, "DELETE");
      setUsers((current) => current.filter((account) => account.id !== deleteTarget.id));
      setDeleteTarget(null);
      setDeleteConfirmation("");
      setMessage("Suspended user deleted successfully.");
    } catch {
      setMessage("User could not be deleted. No changes were made.");
    } finally {
      setDeleting(false);
    }
  };
  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <aside className="w-64 border-r border-border bg-card p-4">
        <div className="mb-7 flex items-center gap-3">
          <img
            src="/brand/aeroguard-icon.png"
            alt="AeroGuard drone logo"
            className="size-10 rounded-md object-cover"
          />
          <div>
            <div className="font-semibold">Administration</div>
            <div className="text-xs text-muted-foreground">AeroGuard</div>
          </div>
        </div>
        <nav className="space-y-1 text-sm">
          {[
            [Activity, "Overview"],
            [Users, "Users"],
            [UserPlus, "Verification Requests"],
            [ClipboardList, "System Activity"],
            [ClipboardList, "Audit Logs"],
            [HeartPulse, "System Health"],
            [Settings, "Settings"],
          ].map(([Icon, label]) => {
            const I = Icon as typeof Activity;
            return (
              <a
                key={String(label)}
                href={`#${String(label).toLowerCase().replaceAll(" ", "-")}`}
                className="flex items-center gap-2 rounded p-2 hover:bg-primary/10"
              >
                <I className="size-4" />
                {String(label)}
              </a>
            );
          })}
        </nav>
        <button
          onClick={() => void logout()}
          className="mt-8 flex items-center gap-2 text-sm text-destructive"
        >
          <LogOut className="size-4" />
          Logout
        </button>
      </aside>
      <main className="min-w-0 flex-1 space-y-6 overflow-y-auto p-6">
        <header>
          <h1 className="font-display text-2xl font-bold">Administrator Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            System monitoring and user administration · {user?.displayName}
          </p>
        </header>
        {message && (
          <div role="status" className="rounded border border-primary/30 bg-primary/5 p-3 text-sm">
            {message}
            {verificationPreviewUrl && (
              <a
                className="ml-2 font-semibold text-primary underline"
                href={verificationPreviewUrl}
                target="_blank"
                rel="noreferrer"
              >
                Verify this user now
              </a>
            )}
          </div>
        )}
        <section id="overview" className="grid grid-cols-2 gap-3 lg:grid-cols-6">
          {Object.entries(counts).map(([label, value]) => (
            <div key={label} className="rounded border border-border bg-card p-4">
              <div className="text-2xl font-bold text-primary">{value}</div>
              <div className="text-xs text-muted-foreground">{label}</div>
            </div>
          ))}
        </section>
        <section id="users" className="rounded border border-border bg-card p-4">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display font-bold">Users</h2>
            <span className="text-xs text-muted-foreground">Updates live through Socket.IO</span>
          </div>
          <form onSubmit={createUser} className="mb-5 grid gap-2 md:grid-cols-4">
            <input
              aria-label="Full name"
              placeholder="Full name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
              minLength={2}
              className="rounded border border-border bg-background p-2 text-sm"
            />
            <input
              aria-label="Email address"
              type="email"
              placeholder="Email address"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              required
              className="rounded border border-border bg-background p-2 text-sm"
            />
            <input
              aria-label="Initial password"
              type="password"
              placeholder="Initial password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              required
              minLength={12}
              className="rounded border border-border bg-background p-2 text-sm"
            />
            <button className="rounded border border-primary/50 bg-primary/10 text-sm font-bold text-primary">
              Create user
            </button>
          </form>
          <div className="mb-4 flex flex-wrap gap-2" aria-label="Filter users">
            {(["ALL", "ACTIVE", "SUSPENDED", "PENDING", "UNASSIGNED"] as const).map((filter) => (
              <button
                key={filter}
                type="button"
                onClick={() => setUserFilter(filter)}
                className={`rounded border px-3 py-1 text-xs ${
                  userFilter === filter
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border text-muted-foreground"
                }`}
              >
                {filter}
              </button>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  {["Name", "Email", "Role", "Verification", "Status", "Created", "Action"].map(
                    (x) => (
                      <th key={x} className="p-2">
                        {x}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((account) => (
                  <tr key={account.id} className="border-b border-border/60">
                    <td className="p-2 font-semibold">{account.displayName}</td>
                    <td className="p-2">{account.email}</td>
                    <td className="p-2">{account.role}</td>
                    <td className="p-2">{account.emailVerifiedAt ? "✓ VERIFIED" : "PENDING"}</td>
                    <td className="p-2">{account.status}</td>
                    <td className="p-2">
                      {new Date(account.createdAt ?? Date.now()).toLocaleDateString()}
                    </td>
                    <td className="p-2">
                      {account.status === "EMAIL_VERIFIED" ? (
                        <select
                          aria-label={`Approve ${account.displayName} as`}
                          defaultValue=""
                          onChange={(e) =>
                            void assign(
                              account,
                              e.target.value as "operator" | "observer" | "commander",
                            )
                          }
                          className="bg-background p-1"
                        >
                          <option value="" disabled>
                            {account.requestedRole
                              ? `Approve (asked for ${account.requestedRole})`
                              : "Approve as…"}
                          </option>
                          <option value="operator">Operator</option>
                          <option value="observer">Observer</option>
                          <option value="commander">Commander</option>
                        </select>
                      ) : account.status === "PENDING_EMAIL_VERIFICATION" ? (
                        <button
                          onClick={() => void resend(account)}
                          className="text-primary underline"
                        >
                          Resend verification email
                        </button>
                      ) : account.status === "ACTIVE" && account.role !== "admin" ? (
                        <button onClick={() => void suspend(account)} className="text-warning">
                          Suspend
                        </button>
                      ) : account.status === "SUSPENDED" ? (
                        <span className="flex flex-wrap gap-x-3 gap-y-1">
                          {account.emailVerifiedAt && account.role !== "admin" && (
                            <button
                              type="button"
                              onClick={() =>
                                void assign(
                                  account,
                                  account.role as "operator" | "observer" | "commander",
                                )
                              }
                              className="text-primary"
                            >
                              Reactivate
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteConfirmation("");
                              setDeleteTarget(account);
                            }}
                            className="inline-flex items-center gap-1 font-semibold text-destructive"
                          >
                            <Trash2 className="size-3" /> Delete User
                          </button>
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <AlertDialog
          open={deleteTarget !== null}
          onOpenChange={(open) => {
            if (!open && !deleting) {
              setDeleteTarget(null);
              setDeleteConfirmation("");
            }
          }}
        >
          <AlertDialogContent className="border-destructive/40 bg-card">
            <AlertDialogHeader>
              <AlertDialogTitle className="font-display text-destructive">
                Delete Suspended User?
              </AlertDialogTitle>
              <AlertDialogDescription>
                This permanently removes the suspended account and private authentication data.
                Operational mission and safety history is preserved without a live account link.
              </AlertDialogDescription>
            </AlertDialogHeader>
            {deleteTarget && (
              <div className="space-y-2 rounded border border-border bg-background p-3 text-sm">
                <div>Name: {deleteTarget.displayName}</div>
                <div>Email: {deleteTarget.email.replace(/^(.).*(@.*)$/, "$1***$2")}</div>
                <div>Role: {deleteTarget.role}</div>
                <div>Status: Suspended</div>
              </div>
            )}
            <label className="space-y-2 text-sm">
              <span>Type DELETE to confirm</span>
              <input
                aria-label="Type DELETE to confirm"
                value={deleteConfirmation}
                onChange={(event) => setDeleteConfirmation(event.target.value)}
                autoComplete="off"
                className="w-full rounded border border-destructive/40 bg-background p-2"
              />
            </label>
            <p className="text-xs font-semibold text-destructive">This action cannot be undone.</p>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={deleteConfirmation !== "DELETE" || deleting}
                onClick={(event) => {
                  event.preventDefault();
                  void deleteSuspendedUser();
                }}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {deleting ? "Deleting…" : "Delete Permanently"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <section id="system-activity" className="rounded border border-border bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display font-bold">AI Detection Monitoring</h2>
            <span className="text-xs text-muted-foreground">Live, read-only model output</span>
          </div>
          <div className="mb-6 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  {["Track", "Class", "Confidence", "State", "Model", "Frames", "Last seen"].map(
                    (x) => (
                      <th key={x} className="p-2">
                        {x}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {detections.map((detection) => (
                  <tr key={detection.id} className="border-b border-border/60">
                    <td className="p-2">{detection.trackId ?? detection.id}</td>
                    <td className="p-2">{detection.class}</td>
                    <td className="p-2">{(detection.confidence * 100).toFixed(1)}%</td>
                    <td className="p-2">{detection.status}</td>
                    <td className="p-2">{detection.modelName ?? "Unknown"}</td>
                    <td className="p-2">{detection.frameCount ?? 1}</td>
                    <td className="p-2">
                      {detection.lastSeen ? new Date(detection.lastSeen).toLocaleString() : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {detections.length === 0 && (
              <p className="p-3 text-sm text-muted-foreground">No persisted AI detections.</p>
            )}
          </div>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display font-bold">Live Alert Monitoring</h2>
            <span className="text-xs text-muted-foreground">Read-only lifecycle view</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  {["Alert", "Mission", "Status", "Assigned", "Updated"].map((x) => (
                    <th key={x} className="p-2">
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {alerts.map((alert) => (
                  <tr key={alert.id} className="border-b border-border/60">
                    <td className="p-2">
                      <div className="font-semibold">{alert.title}</div>
                      <div className="text-muted-foreground">{alert.id}</div>
                    </td>
                    <td className="p-2">{alert.mission}</td>
                    <td className="p-2 font-semibold text-primary">{alert.status}</td>
                    <td className="p-2">{alert.assignedToName ?? "Unassigned"}</td>
                    <td className="p-2">
                      {new Date(alert.updatedAt ?? alert.createdAt ?? Date.now()).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {alerts.length === 0 && (
              <p className="p-3 text-sm text-muted-foreground">No persisted alerts.</p>
            )}
          </div>
        </section>
        <section className="rounded border border-border bg-card p-4">
          <div className="mb-3 flex justify-between">
            <h2 className="font-display font-bold">Mission Monitoring</h2>
            <span className="text-xs text-muted-foreground">Read-only</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr>
                  {["Mission", "Alert", "Status", "Operator", "Waypoints"].map((x) => (
                    <th key={x} className="p-2">
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {missions.map((m) => (
                  <tr key={m.id} className="border-t border-border">
                    <td className="p-2">{m.id}</td>
                    <td className="p-2">{m.alertId ?? "—"}</td>
                    <td className="p-2 text-primary">{m.status}</td>
                    <td className="p-2">{m.assignedTo ?? "Unassigned"}</td>
                    <td className="p-2">{m.waypoints?.length ?? "Open mission"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section id="audit-logs" className="rounded border border-border bg-card p-4">
          <h2 className="mb-3 font-display font-bold">Audit Logs</h2>
          <div className="max-h-80 overflow-auto">
            {audits.map((a) => (
              <div
                key={a.id}
                className="flex justify-between border-b border-border/50 py-2 text-xs"
              >
                <span>
                  {a.action} · {a.role ?? "system"}
                </span>
                <span className="text-muted-foreground">
                  {a.result} · {new Date(a.occurredAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </section>
        <section
          id="system-health"
          className="rounded border border-success/30 bg-success/5 p-4 text-sm text-success"
        >
          System monitoring: API connected · database and mission activity available read-only.
        </section>
      </main>
    </div>
  );
}
