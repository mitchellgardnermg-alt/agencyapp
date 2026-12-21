export function notificationIdFromForm(value: FormDataEntryValue | null): number | null {
  if (value == null || value === "") return null;
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) return null;
  return id;
}
