const LIKE_META = /[\\%_]/g;

export function auditActionQuery(value: string | undefined): string {
  const typed = (value ?? "").trim().slice(0, 40);
  if (!typed) return "";
  const normalized = typed.toLowerCase().replace(/[\s-]+/g, "_").replace(/_+/g, "_");
  return normalized.replace(LIKE_META, (character) => `\\${character}`);
}
