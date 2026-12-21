import { z } from "zod";

export const workerProfileSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(30).optional().default(""),
  line1: z.string().trim().max(160).optional().default(""),
  city: z.string().trim().max(80).optional().default(""),
  postcode: z.string().trim().max(12).optional().default(""),
  emergencyName: z.string().trim().max(120).optional().default(""),
  emergencyPhone: z.string().trim().max(30).optional().default(""),
});

export const clientProfileSchema = z.object({
  contact: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(30).optional().default(""),
  email: z.string().trim().email().max(160),
});

export type WorkerProfileInput = z.infer<typeof workerProfileSchema>;
export type ClientProfileInput = z.infer<typeof clientProfileSchema>;

export function workerAddress(input: WorkerProfileInput) {
  return {
    line1: input.line1 || null,
    city: input.city || null,
    postcode: input.postcode ? input.postcode.toUpperCase() : null,
  };
}

export function workerEmergency(input: WorkerProfileInput) {
  return {
    name: input.emergencyName || null,
    phone: input.emergencyPhone || null,
  };
}
