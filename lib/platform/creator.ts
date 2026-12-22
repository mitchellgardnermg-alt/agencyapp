export function platformAdminEmails(raw: string | undefined): Set<string> {
  if (!raw) return new Set();
  const emails = raw
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.includes("@") && !part.includes(" "));
  return new Set(emails);
}

export function isPlatformAdmin(email: string | null | undefined, raw = process.env.PLATFORM_ADMIN_EMAILS): boolean {
  if (!email) return false;
  const normalised = email.trim().toLowerCase();
  if (!normalised.includes("@")) return false;
  return platformAdminEmails(raw).has(normalised);
}

export function positiveId(value: string): number | null {
  if (!/^[1-9]\d*$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

export function isCreatorTestAccount(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalised = email.trim().toLowerCase();
  const at = normalised.lastIndexOf("@");
  if (at <= 0) return false;
  const local = normalised.slice(0, at);
  const domain = normalised.slice(at + 1);
  return domain.endsWith(".test") || /\+(worker|client|test)(?:[.+-]|$)/.test(local);
}
