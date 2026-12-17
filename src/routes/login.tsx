import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { runtimeConfig } from "@/config/runtime";
import { authService } from "@/services/api/auth-service";

export const Route = createFileRoute("/login")({ component: LoginPage });

function LoginPage() {
  const { login, demoLogin } = useAuth();
  const navigate = useNavigate();
  // Demo credentials are pre-filled only in local dev builds, never in production bundles.
  const [email, setEmail] = useState(import.meta.env.DEV ? "operator@aegis.local" : "");
  const [password, setPassword] = useState(import.meta.env.DEV ? "AegisDemo!2026" : "");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [registrationCreated, setRegistrationCreated] = useState(false);
  const [name, setName] = useState("");
  const [requestedRole, setRequestedRole] = useState<"observer" | "operator" | "commander">(
    "observer",
  );
  const [resetRequested, setResetRequested] = useState(false);
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const demo = runtimeConfig.defaultDataMode === "demo";

  const run = async (action: () => Promise<import("@/services/api/auth-service").AuthUser>) => {
    setBusy(true);
    setError(undefined);
    try {
      const nextUser = await action();
      await navigate({
        to: nextUser.mustChangePassword
          ? "/change-password"
          : nextUser.role === "admin"
            ? "/admin"
            : "/dashboard",
      });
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

  const runRegistration = async () => {
    setBusy(true);
    setError(undefined);
    try {
      if (!registrationCreated) {
        const result = await authService.register({
          name,
          email,
          password,
          requestedRole,
        });
        setRegistrationCreated(true);
        if (!result.emailSent)
          setError("Account created, but email delivery must be configured by an administrator.");
      } else {
        const result = await authService.verifyRegistration(email, code);
        setError(result.message);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Registration failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen place-items-center bg-background p-4">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (registering) void runRegistration();
          else if (recovery) void runRecovery();
          else void run(() => login(email, password));
        }}
        className="w-full max-w-sm rounded-sm border border-primary/30 bg-card p-6 shadow-2xl"
      >
        <div className="mb-6 flex items-center gap-3">
          <img
            src="/brand/aeroguard-icon.png"
            alt="AeroGuard drone logo"
            className="size-12 rounded-md object-cover"
          />
          <div>
            <h1 className="font-display text-lg font-bold">AeroGuard</h1>
            <p className="label-xs">Secure mission access</p>
          </div>
        </div>
        <div className="mb-4 rounded-sm border border-warning/35 bg-warning/10 p-2 text-center text-[10px] font-bold text-warning">
          {demo ? "DEMO / SIMULATION MODE" : "LIVE MODE"}
        </div>
        {registering && !registrationCreated && (
          <label className="mb-3 block text-xs font-semibold">
            Full name
            <input
              aria-label="Full name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="mt-1 w-full rounded-sm border border-border bg-background px-3 py-2"
              required
              minLength={2}
            />
          </label>
        )}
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
        {!recovery && (!registering || !registrationCreated) && (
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
              maxLength={128}
              pattern="(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9]).{12,128}"
            />
            {registering && (
              <span className="mt-1 block text-[10px] text-muted-foreground">
                Use 12+ characters with uppercase, lowercase, number, and symbol.
              </span>
            )}
          </label>
        )}
        {registering && !registrationCreated && (
          <label className="mb-4 block text-xs font-semibold">
            Requested role
            <select
              aria-label="Requested role"
              value={requestedRole}
              onChange={(event) => setRequestedRole(event.target.value as typeof requestedRole)}
              className="mt-1 w-full rounded-sm border border-border bg-background px-3 py-2"
            >
              <option value="observer">Observer</option>
              <option value="operator">Operator</option>
              <option value="commander">Commander</option>
            </select>
            <span className="mt-1 block text-[10px] text-muted-foreground">
              An administrator must approve the requested role. Administrator cannot be
              self-selected.
            </span>
          </label>
        )}
        {registering && registrationCreated && (
          <label className="mb-4 block text-xs font-semibold">
            Email verification code
            <input
              aria-label="Registration verification code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              className="mt-1 w-full rounded-sm border border-border bg-background px-3 py-2"
              maxLength={6}
              required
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
          {registering
            ? registrationCreated
              ? "VERIFY EMAIL"
              : "CREATE ACCOUNT"
            : recovery
              ? resetRequested
                ? "RESET PASSWORD"
                : "SEND RESET CODE"
              : "LOGIN"}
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
        {!demo && !registering && (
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
        {registering && registrationCreated && (
          <button
            type="button"
            onClick={() =>
              void authService
                .resendRegistrationCode(email)
                .then(() => setError("A new code was requested."))
            }
            className="mt-2 w-full text-xs text-muted-foreground underline"
          >
            Resend verification email
          </button>
        )}
      </form>
    </div>
  );
}
