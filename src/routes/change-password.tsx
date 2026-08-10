import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { authService } from "@/services/api/auth-service";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/change-password")({ component: ChangePassword });
function ChangePassword() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [currentPassword, setCurrent] = useState("");
  const [newPassword, setNext] = useState("");
  const [error, setError] = useState("");
  return (
    <div className="grid min-h-screen place-items-center bg-background p-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError("");
          void authService
            .changePassword(currentPassword, newPassword)
            .then(async () => {
              await logout();
              await navigate({ to: "/login" });
            })
            .catch((x: unknown) =>
              setError(x instanceof Error ? x.message : "Password change failed"),
            );
        }}
        className="w-full max-w-sm rounded border border-primary/30 bg-card p-6"
      >
        <h1 className="font-display text-xl font-bold">Change temporary password</h1>
        <p className="mb-4 mt-1 text-xs text-muted-foreground">
          {user?.email} must choose a private password before dashboard access.
        </p>
        <input
          aria-label="Current password"
          type="password"
          placeholder="Initial password"
          value={currentPassword}
          onChange={(e) => setCurrent(e.target.value)}
          required
          className="mb-3 w-full rounded border border-border bg-background p-2"
        />
        <input
          aria-label="New password"
          type="password"
          placeholder="New strong password"
          value={newPassword}
          onChange={(e) => setNext(e.target.value)}
          required
          minLength={12}
          pattern="(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9]).{12,128}"
          className="mb-3 w-full rounded border border-border bg-background p-2"
        />
        {error && <p className="mb-3 text-xs text-destructive">{error}</p>}
        <button className="w-full rounded border border-primary/50 bg-primary/10 py-2 text-xs font-bold text-primary">
          SAVE NEW PASSWORD
        </button>
      </form>
    </div>
  );
}
