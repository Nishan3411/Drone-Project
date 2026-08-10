import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { authService, type AuthUser } from "@/services/api/auth-service";
import { authToken } from "@/services/api/api-client";

const USER_KEY = "aegis.auth.user";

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
  demoLogin(): Promise<AuthUser>;
  logout(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setUser(storedUser());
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
      async demoLogin() {
        const next = await authService.demoLogin();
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
