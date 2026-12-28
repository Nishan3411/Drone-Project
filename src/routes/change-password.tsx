import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import {
  AUTH_LINK,
  AuthMessage,
  AuthPage,
  isStrongPassword,
  PasswordField,
} from "@/components/aegis/auth-page";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";
import { authService } from "@/services/api/auth-service";

export const Route = createFileRoute("/change-password")({
  head: () => ({ meta: [{ title: "Choose your password — AeroGuard" }] }),
  component: ChangePassword,
});

/** First sign-in with an account an administrator made: its password has to be replaced. */
function ChangePassword() {
  const { user, login, logout } = useAuth();
  const navigate = useNavigate();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeated, setRepeated] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const save = async () => {
    if (!user) return;
    setError(undefined);
    if (!isStrongPassword(next)) return setError("The password does not meet every rule yet.");
    if (next !== repeated) return setError("The two passwords are not the same.");
    setBusy(true);
    try {
      await authService.changePassword(current, next);
      // Changing the password ends every session, so start a fresh one.
      const refreshed = await login(user.email, next);
      await navigate({ to: refreshed.role === "admin" ? "/admin" : "/dashboard" });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The password could not be changed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthPage
      title="Choose your password"
      text={`${user?.email ?? "Your account"} was set up by an administrator. Replace the password they gave you.`}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <PasswordField label="Password you were given" value={current} onChange={setCurrent} />
        <PasswordField label="New password" value={next} onChange={setNext} isNew />
        <PasswordField label="Repeat password" value={repeated} onChange={setRepeated} />
        {error && <AuthMessage tone="error">{error}</AuthMessage>}
        <Button type="submit" size="lg" disabled={busy} className="mb-5 w-full">
          {busy && <Loader2 className="animate-spin" aria-hidden />}
          Save and continue
        </Button>
        <button type="button" className={AUTH_LINK} onClick={() => void logout()}>
          Sign out
        </button>
      </form>
    </AuthPage>
  );
}
