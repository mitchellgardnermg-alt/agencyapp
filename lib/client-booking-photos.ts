import type { ClientAssignedWorker } from "@/lib/client-workers";
import { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export async function withWorkerPhotos(
  supabase: Supabase,
  workers: Array<string | ClientAssignedWorker>,
): Promise<Array<string | ClientAssignedWorker>> {
  return Promise.all(workers.map(async (worker) => {
    if (typeof worker === "string" || !worker.photoPath) return worker;
    const signed = await supabase.storage.from("avatars").createSignedUrl(worker.photoPath, 60 * 60);
    return { ...worker, photoUrl: signed.data?.signedUrl ?? null };
  }));
}
