import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

export type Theme = "dark" | "light";

interface StoredView {
  theme: Theme;
  presenting: boolean;
  /** The console theme to go back to when presentation mode ends. */
  themeBeforePresenting?: Theme | undefined;
}

const STORAGE_KEY = "aegis.view.v1";

/**
 * Runs inline in <head> before the first paint, so a reload never flashes the wrong theme or
 * text size. Keep it in step with applyView().
 */
export const VIEW_BOOT_SCRIPT = `try{var v=JSON.parse(localStorage.getItem("${STORAGE_KEY}")||"{}"),d=document.documentElement;if(v.theme==="light"){d.classList.remove("dark");d.classList.add("light")}if(v.presenting)d.setAttribute("data-present","")}catch(e){}`;

function readView(): StoredView {
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<StoredView>;
    return {
      theme: raw.theme === "light" ? "light" : "dark",
      presenting: raw.presenting === true,
      themeBeforePresenting: raw.themeBeforePresenting,
    };
  } catch {
    return { theme: "dark", presenting: false };
  }
}

function applyView({ theme, presenting }: StoredView) {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.classList.toggle("light", theme === "light");
  root.toggleAttribute("data-present", presenting);
}

interface ViewSettings {
  theme: Theme;
  presenting: boolean;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  /** Bigger text, no sidebar and the light theme, for a projector. */
  setPresenting: (on: boolean) => void;
}

const ViewSettingsContext = createContext<ViewSettings | null>(null);

export function ViewSettingsProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<StoredView>({ theme: "dark", presenting: false });

  useEffect(() => setView(readView()), []);

  const update = useCallback((next: (current: StoredView) => StoredView) => {
    setView((current) => {
      const value = next(current);
      applyView(value);
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
      } catch {
        // Private browsing: the setting still applies to this page.
      }
      return value;
    });
  }, []);

  // Stable callbacks, so effects that depend on them do not re-run when the view changes.
  const setTheme = useCallback(
    (theme: Theme) => update((current) => ({ ...current, theme })),
    [update],
  );
  const toggleTheme = useCallback(
    () => update((current) => ({ ...current, theme: current.theme === "dark" ? "light" : "dark" })),
    [update],
  );
  const setPresenting = useCallback(
    (on: boolean) =>
      update((current) => {
        if (on === current.presenting) return current;
        return on
          ? { theme: "light", presenting: true, themeBeforePresenting: current.theme }
          : { theme: current.themeBeforePresenting ?? current.theme, presenting: false };
      }),
    [update],
  );

  const value = useMemo<ViewSettings>(
    () => ({
      theme: view.theme,
      presenting: view.presenting,
      setTheme,
      toggleTheme,
      setPresenting,
    }),
    [setPresenting, setTheme, toggleTheme, view.presenting, view.theme],
  );

  return <ViewSettingsContext.Provider value={value}>{children}</ViewSettingsContext.Provider>;
}

export function useViewSettings() {
  const value = useContext(ViewSettingsContext);
  if (!value) throw new Error("useViewSettings must be used inside ViewSettingsProvider");
  return value;
}
