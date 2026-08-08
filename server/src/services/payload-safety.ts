import { z } from "zod";

export const authorizationRequestSchema = z.object({
  missionId: z.string().min(1),
  payloadId: z.string().min(1),
  targetId: z.string().min(1),
  confidence: z.number().min(90).max(100),
  tracking: z.literal(true),
  locationVerified: z.literal(true),
  geofenceClear: z.literal(true),
  groundClear: z.literal(true),
  weatherSafe: z.literal(true),
});

export function authorizationExpiresAt() {
  return new Date(Date.now() + 2 * 60_000).toISOString();
}
