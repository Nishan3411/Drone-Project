import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { runtimeConfig } from "@/config/runtime";
import { authService } from "@/services/api/auth-service";

export const Route = createFileRoute("/login")({ component: LoginPage });

function LoginPage() {
  const { login, demoLogin } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("operator@aegis.local");
  const [password, setPassword] = useState("AegisDemo!2026");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [resetRequested, setResetRequested] = useState(false);
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const demo = runtimeConfig.defaultDataMode === "demo";

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await action();
      await navigate({ to: "/" });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Login failed");
    } finally {
      setBusy(false);
    }
  };

  const runRecovery = async () => {
    setBusy(true);
    setError(undefined);
    try {
      if (!resetRequested) {
        await authService.requestPasswordReset(email);
        setResetRequested(true);
      } else {
        await authService.resetPassword(email, code, newPassword);
        setRecovery(false);
        setResetRequested(false);
        setPassword("");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Recovery request failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen place-items-center bg-background p-4">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (recovery) void runRecovery();
          else void run(() => login(email, password));
        }}
        className="w-full max-w-sm rounded-sm border border-primary/30 bg-card p-6 shadow-2xl"
      >
        <div className="mb-6 flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-sm border border-primary/40 bg-primary/10">
            <ShieldCheck className="size-5 text-primary" />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold">AI RESCUE COMMAND</h1>
            <p className="label-xs">Secure mission access</p>
          </div>
        </div>
        <div className="mb-4 rounded-sm border border-warning/35 bg-warning/10 p-2 text-center text-[10px] font-bold text-warning">
          {demo ? "DEMO / SIMULATION MODE" : "LIVE MODE"}
        </div>
        <label className="mb-3 block text-xs font-semibold">
          Email
          <input
            aria-label="Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded-sm border border-border bg-background px-3 py-2"
            required
          />
        </label>
        {!recovery && (
          <label className="mb-4 block text-xs font-semibold">
            Password
            <input
              aria-label="Password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-sm border border-border bg-background px-3 py-2"
              required
              minLength={12}
            />
          </label>
        )}
        {recovery && resetRequested && (
          <>
            <label className="mb-3 block text-xs font-semibold">
              Six-digit code
              <input
                aria-label="Reset code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="mt-1 w-full rounded-sm border border-border bg-background px-3 py-2"
                maxLength={6}
                required
              />
            </label>
            <label className="mb-4 block text-xs font-semibold">
              New password
              <input
                aria-label="New password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="mt-1 w-full rounded-sm border border-border bg-background px-3 py-2"
                minLength={12}
                required
              />
            </label>
          </>
        )}
        {error && (
          <p role="alert" className="mb-3 text-xs text-destructive">
            {error}
          </p>
        )}
        <button
          disabled={busy}
          className="w-full rounded-sm border border-primary/50 bg-primary/15 py-2 text-xs font-bold text-primary disabled:opacity-50"
        >
          {recovery ? (resetRequested ? "RESET PASSWORD" : "SEND RESET CODE") : "LOGIN"}
        </button>
        {demo && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(demoLogin)}
            className="mt-2 w-full rounded-sm border border-warning/40 py-2 text-xs font-bold text-warning"
          >
            DEMO OPERATOR LOGIN
          </button>
        )}
        {!demo && (
          <button
            type="button"
            onClick={() => {
              setRecovery((value) => !value);
              setResetRequested(false);
              setError(undefined);
            }}
            className="mt-3 w-full text-xs text-primary underline"
          >
            {recovery ? "Return to login" : "Forgot password?"}
          </button>
        )}
      </form>
    </div>
  );
}
