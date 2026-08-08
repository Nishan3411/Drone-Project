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
};
