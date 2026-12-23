import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Loader2, PackageCheck, ScanSearch, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth-context";
import { runtimeConfig } from "@/config/runtime";
import { authService } from "@/services/api/auth-service";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: "Sign in — AeroGuard" }] }),
  component: LoginPage,
});

const STEPS = [
  { icon: ScanSearch, title: "Scout finds", text: "On-device AI spots people in the flood video." },
  {
    icon: UserCheck,
    title: "Human confirms",
    text: "An operator checks each person before anything flies.",
  },
  {
    icon: PackageCheck,
    title: "Courier delivers",
    text: "A second drone drops the right kit where they are.",
  },
];

const FIELD = "mb-4 block text-sm font-medium";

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

  const heading = registering
    ? registrationCreated
      ? "Check your email"
      : "Create an account"
    : recovery
      ? "Reset your password"
      : "Sign in";
  const subheading = registering
    ? registrationCreated
      ? `Enter the six-digit code sent to ${email}.`
      : "An administrator approves new accounts and their role."
    : recovery
      ? resetRequested
        ? "Enter the code from your email and choose a new password."
        : "We will email you a six-digit code."
      : "Open AeroGuard mission control.";
  const submitLabel = registering
    ? registrationCreated
      ? "Verify email"
      : "Create account"
    : recovery
      ? resetRequested
        ? "Reset password"
        : "Send reset code"
      : "Sign in";

  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-border bg-surface p-10 lg:flex">
        <div aria-hidden className="tech-grid pointer-events-none absolute inset-0 opacity-50" />
        <Link to="/" className="relative flex w-fit items-center gap-3">
          <img src="/brand/aeroguard-icon.png" alt="" className="size-10 rounded-md object-cover" />
          <span className="text-lg font-semibold">AeroGuard</span>
        </Link>
        <div className="relative max-w-md">
          <h2 className="text-3xl font-semibold leading-tight tracking-tight">
            Find people stranded in floods. Drop the right kit where they are.
          </h2>
          <ol className="mt-8 space-y-5">
            {STEPS.map(({ icon: Icon, title, text }, index) => (
              <li key={title} className="flex gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-full border border-border bg-card text-primary">
                  <Icon className="size-5" aria-hidden />
                </span>
                <span>
                  <span className="block font-medium">
                    {index + 1}. {title}
                  </span>
                  <span className="block text-sm text-muted-foreground">{text}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
        <p className="relative text-sm text-muted-foreground">
          The AI runs in the browser. Every drop is approved by a person.
        </p>
      </aside>

      <main className="grid place-items-center p-6">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (registering) void runRegistration();
            else if (recovery) void runRecovery();
            else void run(() => login(email, password));
          }}
          className="w-full max-w-sm"
        >
          <Link to="/" className="mb-8 flex w-fit items-center gap-3 lg:hidden">
            <img
              src="/brand/aeroguard-icon.png"
              alt=""
              className="size-10 rounded-md object-cover"
            />
            <span className="text-lg font-semibold">AeroGuard</span>
          </Link>
          <div className="mb-6">
            <span
              className={
                demo
                  ? "mb-3 inline-block rounded-full border border-warning/40 bg-warning/10 px-2.5 py-0.5 text-xs font-medium text-warning"
                  : "mb-3 inline-block rounded-full border border-success/40 bg-success/10 px-2.5 py-0.5 text-xs font-medium text-success"
              }
            >
              {demo ? "Simulation mode" : "Live mode"}
            </span>
            <h1 className="text-2xl font-semibold tracking-tight">{heading}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{subheading}</p>
          </div>

          {registering && !registrationCreated && (
            <label className={FIELD}>
              Full name
              <Input
                aria-label="Full name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="mt-1.5 h-10"
                autoComplete="name"
                required
                minLength={2}
              />
            </label>
          )}
          <label className={FIELD}>
            Email
            <Input
              aria-label="Email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 h-10"
              autoComplete="email"
              required
            />
          </label>
          {!recovery && (!registering || !registrationCreated) && (
            <label className={FIELD}>
              Password
              <Input
                aria-label="Password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1.5 h-10"
                autoComplete={registering ? "new-password" : "current-password"}
                required
                minLength={12}
                maxLength={128}
                pattern="(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9]).{12,128}"
              />
              {registering && (
                <span className="mt-1.5 block text-sm font-normal text-muted-foreground">
                  Use 12 or more characters with upper and lower case letters, a number and a
                  symbol.
                </span>
              )}
            </label>
          )}
          {registering && !registrationCreated && (
            <label className={FIELD}>
              Requested role
              <select
                aria-label="Requested role"
                value={requestedRole}
                onChange={(event) => setRequestedRole(event.target.value as typeof requestedRole)}
                className="mt-1.5 h-10 w-full rounded-md border border-input bg-transparent px-3 text-sm"
              >
                <option value="observer">Observer</option>
                <option value="operator">Operator</option>
                <option value="commander">Commander</option>
              </select>
              <span className="mt-1.5 block text-sm font-normal text-muted-foreground">
                An administrator must approve it. Administrator cannot be chosen here.
              </span>
            </label>
          )}
          {registering && registrationCreated && (
            <label className={FIELD}>
              Email verification code
              <Input
                aria-label="Registration verification code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                className="num mt-1.5 h-10 tracking-[0.3em]"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
              />
            </label>
          )}
          {recovery && resetRequested && (
            <>
              <label className={FIELD}>
                Six-digit code
                <Input
                  aria-label="Reset code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="num mt-1.5 h-10 tracking-[0.3em]"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                />
              </label>
              <label className={FIELD}>
                New password
                <Input
                  aria-label="New password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1.5 h-10"
                  autoComplete="new-password"
                  minLength={12}
                  required
                />
              </label>
            </>
          )}
          {error && (
            <p
              role="alert"
              className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </p>
          )}
          <Button type="submit" size="lg" disabled={busy} className="w-full">
            {busy && <Loader2 className="animate-spin" aria-hidden />}
            {submitLabel}
          </Button>
          {demo && !registering && !recovery && (
            <Button
              type="button"
              variant="outline"
              size="lg"
              disabled={busy}
              onClick={() => void run(() => demoLogin())}
              className="mt-2 w-full"
            >
              Continue as demo operator
            </Button>
          )}
          {!demo && !registering && (
            <button
              type="button"
              onClick={() => {
                setRecovery((value) => !value);
                setResetRequested(false);
                setError(undefined);
              }}
              className="mt-4 w-full text-sm text-primary underline-offset-4 hover:underline"
            >
              {recovery ? "Back to sign in" : "Forgot password?"}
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
              className="mt-4 w-full text-sm text-muted-foreground underline-offset-4 hover:underline"
            >
              Resend verification email
            </button>
          )}
        </form>
      </main>
    </div>
  );
}
