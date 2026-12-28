import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { authService, type AuthUser } from "@/services/api/auth-service";
import { authToken, SESSION_EXPIRED_EVENT, setReauthenticator } from "@/services/api/api-client";

const USER_KEY = "aegis.auth.user";
/** Set when the server ended the session, so the sign-in page can say why it appeared. */
export const SESSION_ENDED_KEY = "aegis.auth.ended";

function storedUser() {
  if (typeof window === "undefined" || !authToken.get()) return null;
  try {
    return JSON.parse(window.sessionStorage.getItem(USER_KEY) ?? "null") as AuthUser | null;
  } catch {
    return null;
  }
}

interface AuthContextValue {
  user: AuthUser | null;
  authenticated: boolean;
  ready: boolean;
  login(email: string, password: string): Promise<AuthUser>;
  /** Demo mode only. Without a role the server signs in its first demo user (the operator). */
  demoLogin(role?: "observer" | "operator" | "commander"): Promise<AuthUser>;
  logout(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [ready, setReady] = useState(false);

  // Recover from a rejected session (expired token, or the API restarted and forgot it).
  useEffect(() => {
    const skipLogin = import.meta.env.DEV && import.meta.env["VITE_SKIP_LOGIN"] === "true";
    if (skipLogin)
      setReauthenticator(async () => {
        const next = await authService.demoLogin("commander");
        window.sessionStorage.setItem(USER_KEY, JSON.stringify(next));
        setUser(next);
        return true;
      });
    const expired = () => {
      window.sessionStorage.setItem(SESSION_ENDED_KEY, "1");
      window.sessionStorage.removeItem(USER_KEY);
      setUser(null);
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, expired);
    return () => {
      setReauthenticator(null);
      window.removeEventListener(SESSION_EXPIRED_EVENT, expired);
    };
  }, []);

  useEffect(() => {
    const existing = storedUser();
    // TEMPORARY dev-only bypass: with VITE_SKIP_LOGIN=true, sign in with the demo account
    // automatically instead of showing the email/password form. Never active in production builds.
    if (!existing && import.meta.env.DEV && import.meta.env["VITE_SKIP_LOGIN"] === "true") {
      // Commander can run the whole judge demo, including authorizing and dispatching supplies.
      authService
        .demoLogin("commander")
        .then((next) => {
          window.sessionStorage.setItem(USER_KEY, JSON.stringify(next));
          setUser(next);
        })
        .catch((error: unknown) => console.error("Auto demo login failed", error))
        .finally(() => setReady(true));
      return;
    }
    setUser(existing);
    setReady(true);
  }, []);

  const save = (next: AuthUser) => {
    window.sessionStorage.setItem(USER_KEY, JSON.stringify(next));
    setUser(next);
  };

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      ready,
      authenticated: Boolean(user && authToken.get()),
      async login(email, password) {
        const next = await authService.login(email, password);
        save(next);
        return next;
      },
      async demoLogin(role) {
        const next = await authService.demoLogin(role);
        save(next);
        return next;
      },
      async logout() {
        try {
          await authService.logout();
        } finally {
          window.sessionStorage.removeItem(USER_KEY);
          setUser(null);
        }
      },
    }),
    [ready, user],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
