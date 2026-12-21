type QueryError = { message: string; code?: string };

const FALLBACK = "Something went wrong, please try again";

export function missingDatabaseChange(error: QueryError | null | undefined) {
  const code = error?.code ?? "";
  const message = error?.message ?? "";
  return code === "PGRST202" || code === "PGRST204" || code === "42703" || code === "42883"
    || /could not find the function/i.test(message)
    || /could not find the '[^']+' column/i.test(message)
    || /column .* does not exist/i.test(message);
}

export function friendlyError(error: QueryError | null | undefined): string {
  const message = error?.message?.trim() || FALLBACK;
  const code = error?.code ?? "";
  if (code === "P0001") return message;
  if (code === "23505") return "That already exists";
  if (code === "23503") return "That record is in use";
  if (code === "23514") return "That value is not allowed";
  if (code === "42501" || code.startsWith("PGRST")) return FALLBACK;
  if (/duplicate key value violates unique constraint/i.test(message)) return "That already exists";
  if (/violates foreign key constraint/i.test(message)) return "That record is in use";
  if (/violates check constraint/i.test(message)) return "That value is not allowed";
  if (/row-level security|permission denied/i.test(message)) return FALLBACK;
  if (/^PGRST|Could not find a relationship/i.test(message)) return FALLBACK;
  return message;
}

export async function must<T extends { error: QueryError | null }>(query: PromiseLike<T>): Promise<T> {
  const result = await query;
  if (result.error) throw new Error(friendlyError(result.error));
  return result;
}
