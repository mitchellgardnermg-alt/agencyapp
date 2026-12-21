import type { SupabaseClient } from "@supabase/supabase-js";

export async function signedAvatarMap(supabase: SupabaseClient, paths: Array<string | null | undefined>) {
  const unique = [...new Set(paths.filter((path): path is string => Boolean(path)))];
  const urls = new Map<string, string>();
  if (unique.length === 0) return urls;
  const { data } = await supabase.storage.from("avatars").createSignedUrls(unique, 60 * 60);
  for (const row of data ?? []) {
    if (row.path && row.signedUrl) urls.set(row.path, row.signedUrl);
  }
  return urls;
}

export async function signedAvatarUrl(supabase: SupabaseClient, path: string | null | undefined) {
  if (!path) return null;
  const urls = await signedAvatarMap(supabase, [path]);
  return urls.get(path) ?? null;
}
