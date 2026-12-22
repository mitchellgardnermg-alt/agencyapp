import { z } from "zod";
import { clientAssignedWorkerSchema } from "@/lib/client-workers";
import { friendlyError } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export const clockShiftSchema = z.object({
  positionId: z.coerce.number(),
  client: z.string(),
  venue: z.string(),
  roleName: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  address: z.object({ line1: z.string().optional() }).passthrough().nullable().optional(),
  uniform: z.string().nullable().optional(),
  payRate: z.coerce.number(),
  attendanceStatus: z.string(),
  timesheetStatus: z.string().nullable().optional(),
  noShowRecordedAt: z.string().nullable().optional(),
});

export const workspaceTimesheetSchema = z.object({
  id: z.coerce.number(),
  status: z.string(),
  venue: z.string().optional(),
  client: z.string().optional(),
  worker: z.string().optional(),
  startsAt: z.string(),
  workedMinutes: z.coerce.number(),
  payableMinutes: z.coerce.number(),
  payRate: z.coerce.number().optional(),
  chargeRate: z.coerce.number().optional(),
  clientTotal: z.coerce.number().optional(),
});

export const workspaceSchema = z.object({
  role: z.string(),
  shifts: z.array(clockShiftSchema).default([]),
  timesheets: z.array(workspaceTimesheetSchema).default([]),
});

export const clientBookingSchema = z.object({
  id: z.coerce.number(),
  role: z.string(),
  venue: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  needed: z.coerce.number(),
  filled: z.coerce.number(),
  status: z.string(),
  chargeRate: z.coerce.number(),
  workers: z.array(z.union([z.string(), clientAssignedWorkerSchema])).default([]),
});

export async function loadWorkspace(supabase: Supabase) {
  const { data, error } = await supabase.rpc("get_shift_workspace");
  if (error) return { error: friendlyError(error), workspace: null };
  const parsed = workspaceSchema.safeParse(data ?? { role: "unknown" });
  if (!parsed.success) return { error: "Shift data could not be read", workspace: null };
  return { error: null, workspace: parsed.data };
}
