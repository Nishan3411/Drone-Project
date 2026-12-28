import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { AUTH_FIELD, AUTH_LINK, AuthMessage, AuthPage } from "@/components/aegis/auth-page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/services/api/api-client";
import { authService } from "@/services/api/auth-service";

export const Route = createFileRoute("/verify-email")({
  head: () => ({ meta: [{ title: "Confirm your email — AeroGuard" }] }),
  component: VerifyEmailPage,
});

type Result = { state: "checking" | "confirmed" | "failed"; message?: string };

/** Opened from the link in the sign-up email. */
function VerifyEmailPage() {
  const [result, setResult] = useState<Result>({ state: "checking" });
  const started = useRef(false);

  useEffect(() => {
    // The link works once, and React runs effects twice in development.
    if (started.current) return;
    started.current = true;
    const parameters = new URLSearchParams(window.location.search);
    const userId = parameters.get("user");
    const token = parameters.get("token");
    if (!userId || !token) {
      setResult({ state: "failed", message: "This address is missing its confirmation code." });
      return;
    }
    // Keeps the secret out of the browser history and screenshots.
    window.history.replaceState(window.history.state, "", "/verify-email");
    authService
      .verifyEmailLink(userId, token)
      .then(({ message }) => setResult({ state: "confirmed", message }))
      .catch((cause: unknown) => {
        const message = cause instanceof Error ? cause.message : "The link could not be checked.";
        // Opening the link a second time is not a problem.
        if (cause instanceof ApiError && cause.code === "ALREADY_VERIFIED")
          setResult({ state: "confirmed", message: "Your email is already confirmed." });
        else setResult({ state: "failed", message });
      });
  }, []);

  if (result.state === "checking")
    return (
      <AuthPage title="Confirming your email">
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> One moment…
        </p>
      </AuthPage>
    );
  if (result.state === "confirmed")
    return (
      <AuthPage title="Email confirmed">
        <AuthMessage tone="success">{result.message}</AuthMessage>
        <p className="mb-4 text-sm text-muted-foreground">
          You can sign in as soon as your account is approved.
        </p>
        <Button asChild size="lg" className="w-full">
          <Link to="/login">Go to sign in</Link>
        </Button>
      </AuthPage>
    );
  return (
    <AuthPage title="The link did not work" text="Ask for a new one below.">
      <AuthMessage tone="error">{result.message}</AuthMessage>
      <NewLink />
    </AuthPage>
  );
}

function NewLink() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{ tone: "error" | "success"; text: string }>();
  const [previewUrl, setPreviewUrl] = useState<string>();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        setAnswer(undefined);
        authService
          .resendVerification(email)
          .then((result) => {
            setAnswer({ tone: "success", text: result.message });
            setPreviewUrl(result.previewUrl);
          })
          .catch((cause: unknown) =>
            setAnswer({
              tone: "error",
              text: cause instanceof Error ? cause.message : "The link could not be sent.",
            }),
          )
          .finally(() => setBusy(false));
      }}
    >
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
      {answer && <AuthMessage tone={answer.tone}>{answer.text}</AuthMessage>}
      {previewUrl && (
        <a href={previewUrl} className="mb-4 block text-sm font-semibold text-primary underline">
          Test mode: open the new link
        </a>
      )}
      <Button type="submit" size="lg" disabled={busy} className="mb-5 w-full">
        {busy && <Loader2 className="animate-spin" aria-hidden />}
        Send a new link
      </Button>
      <Link to="/login" className={AUTH_LINK}>
        Back to sign in
      </Link>
    </form>
  );
}
