export function auditActionFilter(value: string | undefined): string {
  return (value ?? "").trim().slice(0, 40).replaceAll("%", "").replaceAll("_", "");
}
