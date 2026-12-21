import { z } from "zod";

export const availabilityKindSchema = z.enum(["available", "unavailable"]);

export function parseAvailabilityKind(value: unknown): "available" | "unavailable" | null {
  const parsed = availabilityKindSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
