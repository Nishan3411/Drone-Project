import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { runtimeConfig } from "@/config/runtime";

export const Route = createFileRoute("/login")({ component: LoginPage });

function LoginPage() {
  const { login, demoLogin } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("operator@aegis.local");
  const [password, setPassword] = useState("AegisDemo!2026");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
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

  return (
    <div className="grid min-h-screen place-items-center bg-background p-4">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void run(() => login(email, password));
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
        {error && (
          <p role="alert" className="mb-3 text-xs text-destructive">
            {error}
          </p>
        )}
        <button
          disabled={busy}
          className="w-full rounded-sm border border-primary/50 bg-primary/15 py-2 text-xs font-bold text-primary disabled:opacity-50"
        >
          LOGIN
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
      </form>
    </div>
  );
}
