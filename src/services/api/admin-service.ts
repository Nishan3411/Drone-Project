import { apiRequest } from "./api-client";
import type { AuthUser } from "./auth-service";

export interface AdminUser extends AuthUser {
  status: "PENDING_VERIFICATION" | "PENDING_APPROVAL" | "ACTIVE" | "DISABLED" | "LOCKED";
  lastLoginAt?: string | null;
  emailVerifiedAt?: string | null;
}

export interface AuditEvent {
  id: number;
  userId?: string | null;
  role?: string | null;
  action: string;
  result: string;
  missionId?: string | null;
  targetId?: string | null;
  occurredAt: string;
}

export const adminService = {
  async users() {
    return (await apiRequest<{ data: AdminUser[] }>("/admin/users")).data;
  },
  async audits() {
    return (await apiRequest<{ data: AuditEvent[] }>("/admin/audit-events")).data;
  },
  async updateUser(user: AdminUser, missionId?: string) {
    return (
      await apiRequest<{ data: AdminUser }>(`/admin/users/${user.id}`, {
        method: "PATCH",
        body: JSON.stringify({ role: user.role, status: user.status, missionId }),
      })
    ).data;
  },
};
