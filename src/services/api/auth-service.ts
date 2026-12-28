import { apiRequest, authToken } from "./api-client";

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: "unassigned" | "observer" | "operator" | "commander" | "admin";
  mustChangePassword?: boolean;
}

export const authService = {
  /** What this server offers: sign-up needs a database, the demo needs demo mode. */
  async options() {
    return (await apiRequest<{ data: { signUp: boolean; demo: boolean } }>("/auth/options")).data;
  },
  async register(input: {
    name: string;
    email: string;
    password: string;
    requestedRole: "observer" | "operator" | "commander";
  }) {
    return (
      await apiRequest<{ data: { email: string; emailSent: boolean; previewUrl?: string } }>(
        "/auth/register",
        { method: "POST", body: JSON.stringify(input) },
      )
    ).data;
  },
  async verifyEmailLink(userId: string, token: string) {
    return (
      await apiRequest<{ data: { status: string; message: string } }>("/auth/email/verify-link", {
        method: "POST",
        body: JSON.stringify({ userId, token }),
      })
    ).data;
  },
  async resendVerification(email: string) {
    return (
      await apiRequest<{ data: { message: string; previewUrl?: string } }>(
        "/auth/register/resend",
        { method: "POST", body: JSON.stringify({ email }) },
      )
    ).data;
  },
  async login(email: string, password: string) {
    const response = await apiRequest<{ data: { token: string; user: AuthUser } }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    authToken.set(response.data.token);
    return response.data.user;
  },
  async demoLogin(role?: "observer" | "operator" | "commander") {
    const response = await apiRequest<{ data: { token: string; user: AuthUser } }>("/auth/demo", {
      method: "POST",
      ...(role ? { body: JSON.stringify({ role }) } : {}),
    });
    authToken.set(response.data.token);
    return response.data.user;
  },
  async logout() {
    try {
      await apiRequest<void>("/auth/logout", { method: "POST" });
    } finally {
      authToken.clear();
    }
  },
  async requestPasswordReset(email: string) {
    return (
      await apiRequest<{ data: { message: string; previewCode?: string } }>(
        "/auth/password/forgot",
        { method: "POST", body: JSON.stringify({ email }) },
      )
    ).data;
  },
  async resetPassword(email: string, code: string, password: string) {
    await apiRequest("/auth/password/reset", {
      method: "POST",
      body: JSON.stringify({ email, code, password }),
    });
  },
  async changePassword(currentPassword: string, newPassword: string) {
    await apiRequest("/auth/password/change", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },
};
