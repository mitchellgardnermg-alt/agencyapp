export const qualificationTypes = [
  { type: "food_hygiene_l2", label: "Food hygiene Level 2", expiry: "required" },
  { type: "personal_licence", label: "Personal licence", expiry: "required" },
  { type: "allergen_awareness", label: "Allergen awareness", expiry: "optional" },
  { type: "first_aid", label: "First aid", expiry: "required" },
] as const;

export type QualificationType = (typeof qualificationTypes)[number]["type"];
export type DocumentType = QualificationType | "right_to_work" | "other";

const labels: Record<string, string> = {
  right_to_work: "Right to work",
  other: "Other document",
  ...Object.fromEntries(qualificationTypes.map((item) => [item.type, item.label])),
};

export function documentLabel(type: string) {
  return labels[type] ?? "Document";
}

export function expiryRequirement(type: string): "required" | "optional" {
  const match = qualificationTypes.find((item) => item.type === type);
  if (!match) return "optional";
  return match.expiry;
}

export function latestByType<T extends { type: string }>(documents: T[]) {
  const seen = new Set<string>();
  const latest: T[] = [];
  for (const document of documents) {
    if (seen.has(document.type)) continue;
    seen.add(document.type);
    latest.push(document);
  }
  return latest;
}

export function isQualification(type: string): type is QualificationType {
  return qualificationTypes.some((item) => item.type === type);
}
