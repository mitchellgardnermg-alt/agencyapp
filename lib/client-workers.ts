import { z } from "zod";

export const clientAssignedWorkerSchema = z.object({
  name: z.string(),
  role: z.string(),
  phone: z.string().nullable().optional(),
  photoPath: z.string().nullable().optional(),
  rightToWork: z.string(),
  foodHygiene: z.string(),
  qualifications: z.array(z.object({
    type: z.string(),
    status: z.string(),
    expiresOn: z.string().nullable().optional(),
  })).optional().default([]),
  attendanceStatus: z.string().nullable().optional(),
  clockedInAt: z.string().nullable().optional(),
  clockedOutAt: z.string().nullable().optional(),
  noShow: z.boolean().nullable().optional(),
});

export type ClientAssignedWorker = z.infer<typeof clientAssignedWorkerSchema> & { photoUrl?: string | null };

export function workerNames(workers: Array<string | { name: string }>): string {
  return workers.map((worker) => (typeof worker === "string" ? worker : worker.name)).join(", ");
}
