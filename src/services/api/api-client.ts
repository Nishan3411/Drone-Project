import { runtimeConfig } from "@/config/runtime";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** The server's machine-readable reason, e.g. "EMAIL_NOT_VERIFIED". */
  get code(): string | undefined {
    return (this.details as { error?: { code?: string } } | undefined)?.error?.code;
  }
}

const TOKEN_KEY = "aegis.auth.token";
export const authToken = {
  get: () => (typeof window === "undefined" ? null : window.sessionStorage.getItem(TOKEN_KEY)),
  set: (token: string) => window.sessionStorage.setItem(TOKEN_KEY, token),
  clear: () => window.sessionStorage.removeItem(TOKEN_KEY),
};

export const SESSION_EXPIRED_EVENT = "aegis:session-expired";

type Reauthenticator = () => Promise<boolean>;
let reauthenticator: Reauthenticator | null = null;
let reauthInFlight: Promise<boolean> | null = null;

/** Registers a silent re-sign-in used when the server rejects an expired/unknown session. */
export function setReauthenticator(fn: Reauthenticator | null) {
  reauthenticator = fn;
}

function reauthenticateOnce() {
  // Many requests can fail together (e.g. after an API restart); share one re-sign-in.
  reauthInFlight ??= (reauthenticator ? reauthenticator() : Promise.resolve(false))
    .catch(() => false)
    .finally(() => {
      reauthInFlight = null;
    });
  return reauthInFlight;
}

export async function apiRequest<T>(path: string, init?: RequestInit, retried = false): Promise<T> {
  const headers = new Headers(init?.headers);
  const token = authToken.get();
  if (token) headers.set("authorization", `Bearer ${token}`);
  if (init?.body != null && !headers.has("content-type"))
    headers.set("content-type", "application/json");
  const response = await fetch(`${runtimeConfig.apiBaseUrl}${path}`, {
    ...init,
    headers,
  }).catch((cause: unknown) => {
    if (init?.signal?.aborted) throw cause;
    // The browser's own text ("Failed to fetch", "Load failed") tells people nothing.
    throw new ApiError("Cannot reach the AeroGuard server. Check that it is running.", 0);
  });
  if (response.status === 401 && !path.startsWith("/auth/") && token) {
    if (!retried && (await reauthenticateOnce())) return apiRequest<T>(path, init, true);
    authToken.clear();
    if (typeof window !== "undefined") window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  }
  if (!response.ok) {
    let details: unknown;
    try {
      details = await response.json();
    } catch {
      details = undefined;
    }
    const message =
      typeof details === "object" &&
      details !== null &&
      "error" in details &&
      typeof (details as { error?: { message?: unknown } }).error?.message === "string"
        ? (details as { error: { message: string } }).error.message
        : `Request failed with status ${response.status}`;
    throw new ApiError(message, response.status, details);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

/** Downloads an authenticated file (e.g. a CSV report); a plain link would not send the token. */
export async function apiDownload(path: string, filename: string, retried = false): Promise<void> {
  const token = authToken.get();
  const response = await fetch(`${runtimeConfig.apiBaseUrl}${path}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  if (response.status === 401 && !retried && token && (await reauthenticateOnce()))
    return apiDownload(path, filename, true);
  if (!response.ok) throw new ApiError(`Download failed (${response.status})`, response.status);
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
