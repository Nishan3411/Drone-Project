import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { authService } from "@/services/api/auth-service";

export const Route = createFileRoute("/verify-email")({ component: VerifyEmailPage });

function maskEmail(email: string) {
  const [local, domain] = email.split("@");
  return local && domain ? `${local[0]}***@${domain}` : "your email address";
}

function VerifyEmailPage() {
  const parameters =
    typeof window === "undefined"
      ? new URLSearchParams()
      : new URLSearchParams(window.location.search);
  const initialEmail = parameters.get("email") ?? "";
  const linkUserId = parameters.get("user") ?? "";
  const linkToken = parameters.get("token") ?? "";
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [remaining, setRemaining] = useState(300);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const linkStarted = useRef(false);
  useEffect(() => {
    const timer = window.setInterval(() => setRemaining((v) => Math.max(0, v - 1)), 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!linkUserId || !linkToken || linkStarted.current) return;
    linkStarted.current = true;
    window.history.replaceState({}, "", "/verify-email");
    setBusy(true);
    void authService
      .verifyEmailLink(linkUserId, linkToken)
      .then((result) => setMessage(result.message))
      .catch((error: unknown) =>
        setMessage(error instanceof Error ? error.message : "Verification link failed"),
      )
      .finally(() => setBusy(false));
  }, [linkToken, linkUserId]);
  const countdown = useMemo(
    () =>
      `${String(Math.floor(remaining / 60)).padStart(2, "0")}:${String(remaining % 60).padStart(2, "0")}`,
    [remaining],
  );
  const verify = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const result = await authService.verifyRegistration(email, code);
      setMessage(result.message);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Verification failed");
    } finally {
      setBusy(false);
    }
  };
  const resend = async () => {
    setBusy(true);
    try {
      await authService.resendRegistrationCode(email);
      setRemaining(300);
      setMessage("If verification is pending, a new code was sent.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Unable to resend code");
    } finally {
      setBusy(false);
    }
  };
  if (linkUserId && linkToken)
    return (
      <div className="grid min-h-screen place-items-center bg-background p-4">
        <div className="w-full max-w-sm rounded border border-primary/30 bg-card p-6 text-center">
          <ShieldCheck className="mx-auto mb-3 text-primary" />
          <h1 className="font-display text-xl font-bold">Email Verification</h1>
          <p role="status" className="my-4 text-sm text-muted-foreground">
            {busy ? "Verifying your secure email link…" : message}
          </p>
          {!busy && (
            <Link to="/login" className="text-sm text-primary underline">
              Continue to login
            </Link>
          )}
        </div>
      </div>
    );
  return (
    <div className="grid min-h-screen place-items-center bg-background p-4">
      <form
        onSubmit={verify}
        className="w-full max-w-sm rounded border border-primary/30 bg-card p-6"
      >
        <ShieldCheck className="mb-3 text-primary" />
        <h1 className="font-display text-xl font-bold">Verify Your Email</h1>
        <p className="mb-5 mt-1 text-xs text-muted-foreground">
          Open the secure verification link sent to {maskEmail(email)}. Code entry remains available
          for older emails.
        </p>
        {!initialEmail && (
          <label className="mb-3 block text-xs font-semibold">
            Email
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="mt-1 w-full rounded border border-border bg-background p-2"
            />
          </label>
        )}
        <label className="block text-xs font-semibold">
          Verification code
          <input
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            required
            className="mt-1 w-full rounded border border-border bg-background p-3 text-center font-mono text-xl tracking-[.5em]"
          />
        </label>
        <p className="my-3 text-center text-xs text-muted-foreground">
          Code expires in {countdown}
        </p>
        {message && (
          <p role="status" className="mb-3 text-xs text-primary">
            {message}
          </p>
        )}
        <button
          disabled={busy || code.length !== 6}
          className="w-full rounded border border-primary/50 bg-primary/10 py-2 text-xs font-bold text-primary"
        >
          VERIFY
        </button>
        <button
          type="button"
          disabled={busy || remaining > 0}
          onClick={() => void resend()}
          className="mt-3 w-full text-xs text-muted-foreground underline"
        >
          {remaining > 0 ? `Resend available in ${countdown}` : "Resend verification email"}
        </button>
        <Link to="/login" className="mt-4 block text-center text-xs text-primary underline">
          Return to login
        </Link>
      </form>
    </div>
  );
}
