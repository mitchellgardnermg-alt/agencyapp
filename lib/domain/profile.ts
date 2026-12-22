import { z } from "zod";

const AVATAR_BYTES = 2 * 1024 * 1024;
const AVATAR_TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" } as const;

const optionalText = (max: number) => z.string().trim().max(max).optional().default("");

const PHONE_MESSAGE = "Enter a phone number using digits, spaces, +, - or brackets";

export function isPhoneNumber(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.length > 30) return false;
  if (!/^[0-9 +()\-]+$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}

const phoneField = optionalText(30).refine(isPhoneNumber, PHONE_MESSAGE);

function adultDateOfBirth(value: string) {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const born = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(born.getTime())) return false;
  const today = new Date();
  const youngest = new Date(Date.UTC(today.getUTCFullYear() - 16, today.getUTCMonth(), today.getUTCDate()));
  const oldest = new Date(Date.UTC(today.getUTCFullYear() - 100, today.getUTCMonth(), today.getUTCDate()));
  return born <= youngest && born >= oldest;
}

export const workerProfileSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name").max(120, "Name is too long"),
  phone: phoneField,
  line1: optionalText(160),
  city: optionalText(80),
  postcode: optionalText(12),
  emergencyName: optionalText(120),
  emergencyPhone: phoneField,
  emergencyRelationship: optionalText(80),
  areas: z.string().trim().max(400).optional().default(""),
  maxTravel: z.string().trim().optional().default("").refine(
    (value) => value === "" || (/^\d{1,3}(\.\d{1,2})?$/.test(value) && Number(value) <= 200),
    "Enter travel distance in miles",
  ),
  dateOfBirth: z.string().trim().optional().default("").refine(adultDateOfBirth, "Enter a date of birth, at least 16 years ago"),
});

const emailField = z.string().trim().max(160).transform((value) => value.toLowerCase());

export const clientProfileSchema = z.object({
  company: z.string().trim().min(2, "Enter the company name").max(160, "Company name is too long"),
  contact: z.string().trim().min(2, "Enter a contact name").max(120, "Contact name is too long"),
  phone: phoneField,
  email: emailField.refine((value) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value), "Enter a valid email address"),
  line1: optionalText(160),
  city: optionalText(80),
  postcode: optionalText(12),
  billingSame: z.string().optional().default(""),
  billingLine1: optionalText(160),
  billingCity: optionalText(80),
  billingPostcode: optionalText(12),
});

export const agencyProfileSchema = z.object({
  legalName: z.string().trim().min(2, "Enter the legal name").max(120, "Name is too long"),
  displayName: z.string().trim().min(2, "Enter the name workers and clients see").max(80, "Name is too long"),
  phone: phoneField,
  email: emailField.refine((value) => value === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value), "Enter a valid email address"),
  address: z.string().trim().max(240).optional().default(""),
  vatNumber: optionalText(40),
});

export type ProfileActionState = { formError?: string; fieldErrors?: Record<string, string> };

export type WorkerProfileInput = z.infer<typeof workerProfileSchema>;
export type ClientProfileInput = z.infer<typeof clientProfileSchema>;
export type AgencyProfileInput = z.infer<typeof agencyProfileSchema>;

export type PostalAddress = { line1?: string | null; city?: string | null; postcode?: string | null };
export type EmergencyContact = { name?: string | null; phone?: string | null; relationship?: string | null };

export function compactPostal(line1: string, city: string, postcode: string): PostalAddress {
  const next = postal(line1, city, postcode);
  if (!next.line1 && !next.city && !next.postcode) return {};
  return next;
}

export function workerAddress(input: WorkerProfileInput): PostalAddress {
  return compactPostal(input.line1, input.city, input.postcode);
}

export function workerEmergency(input: WorkerProfileInput): EmergencyContact {
  const next = {
    name: input.emergencyName || null,
    phone: input.emergencyPhone || null,
    relationship: input.emergencyRelationship || null,
  };
  if (!next.name && !next.phone && !next.relationship) return {};
  return next;
}

export function preferredAreas(input: WorkerProfileInput) {
  const seen = new Set<string>();
  const areas: string[] = [];
  for (const part of input.areas.split(",")) {
    const item = part.trim().slice(0, 40);
    const key = item.toLowerCase();
    if (!item || seen.has(key)) continue;
    seen.add(key);
    areas.push(item);
    if (areas.length === 8) break;
  }
  return areas;
}

export function clientAddresses(input: ClientProfileInput) {
  const address = compactPostal(input.line1, input.city, input.postcode);
  const billing = input.billingSame === "on" ? address : compactPostal(input.billingLine1, input.billingCity, input.billingPostcode);
  return { address, billing };
}

export function textField(value: unknown, key: string) {
  if (!value || typeof value !== "object") return "";
  const field = (value as Record<string, unknown>)[key];
  return typeof field === "string" ? field : "";
}

export function addressComplete(value: unknown) {
  return Boolean(textField(value, "line1") && textField(value, "city") && textField(value, "postcode"));
}

export function firstFieldErrors(error: z.ZodError) {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !fields[key]) fields[key] = issue.message;
  }
  return fields;
}

export function avatarExtension(type: string, size: number) {
  const extension = AVATAR_TYPES[type as keyof typeof AVATAR_TYPES];
  if (!extension || size <= 0 || size > AVATAR_BYTES) return null;
  return extension;
}

export type Completeness = { filled: number; total: number; percent: number; missing: string[] };

export function workerCompleteness(input: {
  name: string;
  phone: string;
  line1: string;
  city: string;
  postcode: string;
  emergencyName: string;
  emergencyPhone: string;
  dateOfBirth: string;
  hasPhoto: boolean;
  hasRightToWork: boolean;
  hasFoodHygiene: boolean;
}): Completeness {
  return score([
    ["Full name", input.name.trim().length >= 2],
    ["Phone", input.phone.trim().length > 0],
    ["Address", input.line1.trim().length > 0],
    ["City", input.city.trim().length > 0],
    ["Postcode", input.postcode.trim().length > 0],
    ["Emergency contact", input.emergencyName.trim().length > 0],
    ["Emergency phone", input.emergencyPhone.trim().length > 0],
    ["Date of birth", input.dateOfBirth.trim().length > 0],
    ["Profile photo", input.hasPhoto],
    ["Right to work", input.hasRightToWork],
    ["Food hygiene", input.hasFoodHygiene],
  ]);
}

export function clientCompleteness(input: {
  company: string;
  line1: string;
  city: string;
  postcode: string;
  contact: string;
  phone: string;
  email: string;
  billingComplete: boolean;
}): Completeness {
  const address = input.line1.trim() && input.city.trim() && input.postcode.trim();
  return score([
    ["Company name", input.company.trim().length >= 2],
    ["Company address", Boolean(address)],
    ["Contact name", input.contact.trim().length >= 2],
    ["Phone", input.phone.trim().length > 0],
    ["Email", input.email.trim().length > 0],
    ["Billing address", input.billingComplete],
  ]);
}

export function agencyCompleteness(input: {
  legalName: string;
  displayName: string;
  phone: string;
  email: string;
  address: string;
  hasLogo: boolean;
}): Completeness {
  return score([
    ["Legal name", input.legalName.trim().length >= 2],
    ["Display name", input.displayName.trim().length >= 2],
    ["Phone", input.phone.trim().length > 0],
    ["Email", input.email.trim().length > 0],
    ["Address", input.address.trim().length > 0],
    ["Logo", input.hasLogo],
  ]);
}

function postal(line1: string, city: string, postcode: string): PostalAddress {
  return {
    line1: line1 || null,
    city: city || null,
    postcode: postcode ? postcode.toUpperCase() : null,
  };
}

function score(checks: Array<[string, boolean]>): Completeness {
  const missing = checks.filter(([, done]) => !done).map(([label]) => label);
  const filled = checks.length - missing.length;
  return { filled, total: checks.length, percent: Math.round((filled / checks.length) * 100), missing };
}
