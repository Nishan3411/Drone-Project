import { apiRequest, authToken } from "./api-client";

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: "observer" | "operator" | "commander" | "admin";
}

export const authService = {
  async login(email: string, password: string) {
    const response = await apiRequest<{ data: { token: string; user: AuthUser } }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    authToken.set(response.data.token);
    return response.data.user;
  },
  async demoLogin() {
    const response = await apiRequest<{ data: { token: string; user: AuthUser } }>("/auth/demo", {
      method: "POST",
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
  async requestEmailVerification() {
    await apiRequest("/auth/email/request", { method: "POST" });
  },
  async verifyEmail(code: string) {
    await apiRequest("/auth/email/verify", { method: "POST", body: JSON.stringify({ code }) });
  },
};
