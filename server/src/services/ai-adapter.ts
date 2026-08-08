import { z } from "zod";

export const detectionIngestSchema = z.object({
  id: z.string().min(1),
  missionId: z.string().min(1),
  label: z.enum(["Human", "Vehicle", "Fire", "Unknown"]),
  confidence: z.number().min(0).max(100),
  status: z.enum(["TRACKING", "MONITORING", "LOST"]),
  priority: z.enum(["HIGH", "MEDIUM", "LOW"]),
  lat: z.number(),
  lng: z.number(),
  box: z.object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    w: z.number().positive().max(1),
    h: z.number().positive().max(1),
  }),
  modelVersion: z.string().default("unknown"),
  recordedAt: z.string().datetime(),
});

export type DetectionIngest = z.infer<typeof detectionIngestSchema>;

export interface AiDetectionAdapter {
  ingest(input: unknown): DetectionIngest;
}
export const validatedAiAdapter: AiDetectionAdapter = {
  ingest: (input) => detectionIngestSchema.parse(input),
};
