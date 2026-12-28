import { apiRequest } from "./api-client";
import type { AuthUser } from "./auth-service";
import type { AlertItem } from "@/lib/mission-types";

export interface AdminUser extends AuthUser {
  status:
    | "PENDING_EMAIL_VERIFICATION"
    | "EMAIL_VERIFIED"
    | "ACTIVE"
    | "SUSPENDED"
    | "DISABLED"
    | "LOCKED";
  lastLoginAt?: string | null;
  emailVerifiedAt?: string | null;
  createdAt?: string;
  /** The role the person asked for when signing up; null when an administrator made the account. */
  requestedRole?: "observer" | "operator" | "commander" | null;
  emailSent?: boolean;
  verificationPreviewUrl?: string;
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

export interface AdminDetection {
  id: string;
  missionId?: string | null;
  class: string;
  status: string;
  confidence: number;
  trackId?: string | null;
  activity?: string | null;
  source?: string | null;
  modelName?: string | null;
  modelVersion?: string | null;
  frameCount?: number;
  firstSeen?: string | null;
  lastSeen?: string | null;
  verifiedBy?: string | null;
  verifiedAt?: string | null;
}

export const adminService = {
  async createUser(input: { name: string; email: string; password: string }) {
    return (
      await apiRequest<{ data: AdminUser }>("/admin/users", {
        method: "POST",
        body: JSON.stringify(input),
      })
    ).data;
  },
  async resendVerification(userId: string) {
    return (
      await apiRequest<{ data: { message: string; verificationPreviewUrl?: string } }>(
        `/admin/users/${userId}/resend-verification`,
        { method: "POST" },
      )
    ).data;
  },
  async users() {
    return (await apiRequest<{ data: AdminUser[] }>("/admin/users")).data;
  },
  async deleteSuspendedUser(userId: string, confirmation: "DELETE") {
    return (
      await apiRequest<{ data: { userId: string; deletedAt: string } }>(`/admin/users/${userId}`, {
        method: "DELETE",
        body: JSON.stringify({ confirmation }),
      })
    ).data;
  },
  async audits() {
    return (await apiRequest<{ data: AuditEvent[] }>("/admin/audit-events")).data;
  },
  async alerts() {
    return (await apiRequest<{ data: AlertItem[] }>("/admin/alerts")).data;
  },
  async detections() {
    return (await apiRequest<{ data: AdminDetection[] }>("/admin/detections")).data;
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
