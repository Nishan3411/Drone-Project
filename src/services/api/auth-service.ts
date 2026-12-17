import { apiRequest, authToken } from "./api-client";

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: "unassigned" | "observer" | "operator" | "commander" | "admin";
  mustChangePassword?: boolean;
}

export const authService = {
  async register(input: {
    name: string;
    email: string;
    password: string;
    requestedRole: "observer" | "operator" | "commander";
  }) {
    return (
      await apiRequest<{
        data: { userId: string; email: string; status: string; emailSent: boolean };
      }>("/auth/register", { method: "POST", body: JSON.stringify(input) })
    ).data;
  },
  async verifyRegistration(email: string, code: string) {
    return (
      await apiRequest<{ data: { status: string; message: string } }>("/auth/register/verify", {
        method: "POST",
        body: JSON.stringify({ email, code }),
      })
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
  async resendRegistrationCode(email: string) {
    await apiRequest("/auth/register/resend", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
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
    await apiRequest("/auth/password/forgot", { method: "POST", body: JSON.stringify({ email }) });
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
  async requestEmailVerification() {
    await apiRequest("/auth/email/request", { method: "POST" });
  },
  async verifyEmail(code: string) {
    await apiRequest("/auth/email/verify", { method: "POST", body: JSON.stringify({ code }) });
  },
};
