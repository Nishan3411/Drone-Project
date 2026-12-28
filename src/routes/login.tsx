import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { Loader2, MailCheck } from "lucide-react";
import {
  AUTH_FIELD,
  AUTH_LINK,
  AuthMessage,
  AuthPage,
  isStrongPassword,
  PasswordField,
} from "@/components/aegis/auth-page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SESSION_ENDED_KEY, useAuth } from "@/lib/auth-context";
import { ApiError } from "@/services/api/api-client";
import { authService, type AuthUser } from "@/services/api/auth-service";

type View = "sign-in" | "sign-up" | "check-email" | "forgot" | "reset";
type RequestedRole = "observer" | "operator" | "commander";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: "Sign in — AeroGuard" }] }),
  component: LoginPage,
});

const TITLES: Record<View, string> = {
  "sign-in": "Sign in",
  "sign-up": "Create an account",
  "check-email": "Confirm your email",
  forgot: "Reset your password",
  reset: "Choose a new password",
};

const ROLES: Record<RequestedRole, string> = {
  observer: "Observer: watch rescues",
  operator: "Operator: confirm people and plan missions",
  commander: "Commander: also approve and send deliveries",
};

function LoginPage() {
  const { login, demoLogin } = useAuth();
  const navigate = useNavigate();
  const [view, setView] = useState<View>("sign-in");
  const [options, setOptions] = useState({ signUp: false, demo: false });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [repeated, setRepeated] = useState("");
  const [name, setName] = useState("");
  const [requestedRole, setRequestedRole] = useState<RequestedRole>("observer");
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const [unconfirmed, setUnconfirmed] = useState(false);

  useEffect(() => {
    if (window.sessionStorage.getItem(SESSION_ENDED_KEY)) {
      window.sessionStorage.removeItem(SESSION_ENDED_KEY);
      setNotice("Your session ended. Sign in again to continue.");
    }
    authService
      .options()
      .then(setOptions)
      .catch((cause: unknown) => setError(messageOf(cause)));
  }, []);

  const show = (next: View, message?: string) => {
    setView(next);
    setNotice(message);
    setError(undefined);
    setUnconfirmed(false);
    setPreview(undefined);
    setPassword("");
    setRepeated("");
    setCode("");
  };

  /** Runs one request at a time and shows what went wrong. */
  const attempt = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    setUnconfirmed(false);
    try {
      await action();
    } catch (cause) {
      setError(messageOf(cause));
      setUnconfirmed(cause instanceof ApiError && cause.code === "EMAIL_NOT_VERIFIED");
    } finally {
      setBusy(false);
    }
  };

  const enter = async (user: AuthUser) => {
    await navigate({
      to: user.mustChangePassword
        ? "/change-password"
        : user.role === "admin"
          ? "/admin"
          : "/dashboard",
    });
  };

  const checkNewPassword = () => {
    if (!isStrongPassword(password)) throw new Error("The password does not meet every rule yet.");
    if (password !== repeated) throw new Error("The two passwords are not the same.");
  };

  const submit = () =>
    attempt(async () => {
      if (view === "sign-in") await enter(await login(email, password));
      else if (view === "sign-up") {
        checkNewPassword();
        const result = await authService.register({ name, email, password, requestedRole });
        show("check-email");
        setPreview(result.previewUrl);
        if (!result.emailSent)
          setError("Your account was created, but the email could not be sent. Send it again.");
      } else if (view === "check-email") {
        const result = await authService.resendVerification(email);
        setPreview(result.previewUrl);
        setNotice(result.message);
      } else if (view === "forgot") {
        const result = await authService.requestPasswordReset(email);
        show("reset", `If ${email} has an account, a six-digit code is on its way.`);
        setPreview(result.previewCode);
      } else {
        checkNewPassword();
        await authService.resetPassword(email, code, password);
        show("sign-in", "Your password was changed. Sign in with the new one.");
      }
    });

  const text: Record<View, ReactNode> = {
    "sign-in": "Open AeroGuard mission control.",
    "sign-up": "Confirm your email, then an administrator approves your account.",
    "check-email": (
      <>
        We sent a link to <b className="font-medium text-foreground">{email}</b>. Open it, then wait
        for an administrator to approve your account.
      </>
    ),
    forgot: "We will email you a six-digit code.",
    reset: "Enter the code from the email and your new password.",
  };
  const submitLabel: Record<View, string> = {
    "sign-in": "Sign in",
    "sign-up": "Create account",
    "check-email": "Send the link again",
    forgot: "Send code",
    reset: "Change password",
  };

  return (
    <AuthPage title={TITLES[view]} text={text[view]}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {notice && <AuthMessage tone="success">{notice}</AuthMessage>}

        {view === "check-email" && (
          <div className="mb-4 grid place-items-center rounded-md border border-border bg-card py-6">
            <MailCheck className="size-10 text-primary" aria-hidden />
          </div>
        )}
        {preview && (
          <div className="mb-4 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
            <p>Test mode on this computer: no email was sent.</p>
            {view === "check-email" ? (
              <a href={preview} className="mt-1 inline-block font-semibold text-primary underline">
                Open the confirmation link
              </a>
            ) : (
              <p className="mt-1">
                Your code is <b className="num">{preview}</b>
              </p>
            )}
          </div>
        )}

        {view === "sign-up" && (
          <label className={AUTH_FIELD}>
            Full name
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="mt-1.5 h-10"
              autoComplete="name"
              required
              minLength={2}
              maxLength={120}
            />
          </label>
        )}
        {view !== "check-email" && view !== "reset" && (
          <label className={AUTH_FIELD}>
            Email
            <Input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-1.5 h-10"
              autoComplete="email"
              required
            />
          </label>
        )}
        {view === "reset" && (
          <label className={AUTH_FIELD}>
            Six-digit code
            <Input
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              className="num mt-1.5 h-10 tracking-[0.3em]"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              title="Six digits"
              required
            />
          </label>
        )}
        {view === "sign-in" && (
          <PasswordField label="Password" value={password} onChange={setPassword} />
        )}
        {(view === "sign-up" || view === "reset") && (
          <>
            <PasswordField label="New password" value={password} onChange={setPassword} isNew />
            <PasswordField label="Repeat password" value={repeated} onChange={setRepeated} />
          </>
        )}
        {view === "sign-up" && (
          <label className={AUTH_FIELD}>
            Role you need
            <select
              value={requestedRole}
              onChange={(event) => setRequestedRole(event.target.value as RequestedRole)}
              className="mt-1.5 h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {Object.entries(ROLES).map(([role, label]) => (
                <option key={role} value={role}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}

        {error && (
          <AuthMessage tone="error">
            {error}
            {unconfirmed && (
              <button
                type="button"
                className="mt-1 block font-semibold underline"
                onClick={() => show("check-email")}
              >
                Get a new link
              </button>
            )}
          </AuthMessage>
        )}
        <Button
          type="submit"
          size="lg"
          variant={view === "check-email" ? "outline" : "default"}
          disabled={busy}
          className="w-full"
        >
          {busy && <Loader2 className="animate-spin" aria-hidden />}
          {submitLabel[view]}
        </Button>
        {view === "sign-in" && options.demo && (
          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={busy}
            onClick={() => void attempt(async () => enter(await demoLogin("commander")))}
            className="mt-2 w-full"
          >
            Try the demo without an account
          </Button>
        )}

        <div className="mt-5 flex flex-wrap justify-between gap-x-4 gap-y-2">
          {view !== "sign-in" && (
            <button type="button" className={AUTH_LINK} onClick={() => show("sign-in")}>
              Back to sign in
            </button>
          )}
          {view === "sign-in" && options.signUp && (
            <>
              <button type="button" className={AUTH_LINK} onClick={() => show("sign-up")}>
                Create an account
              </button>
              <button type="button" className={AUTH_LINK} onClick={() => show("forgot")}>
                Forgot password?
              </button>
            </>
          )}
          {view === "reset" && (
            <button type="button" className={AUTH_LINK} onClick={() => show("forgot")}>
              Send another code
            </button>
          )}
        </div>
      </form>
    </AuthPage>
  );
}

function messageOf(cause: unknown) {
  return cause instanceof Error ? cause.message : "Something went wrong. Please try again.";
}
