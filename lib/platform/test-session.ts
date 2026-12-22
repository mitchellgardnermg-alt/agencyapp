import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export const CREATOR_TEST_COOKIE = "shiftpilot_creator_test";
const SESSION_SECONDS = 60 * 60;

export type CreatorTestSession = {
  creatorId: string;
  creatorEmail: string;
  targetId: string;
  targetEmail: string;
  expiresAt: number;
};

function signingSecret() {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required");
  return secret;
}

export function sealCreatorTestSession(payload: CreatorTestSession, secret = signingSecret()): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${signature}`;
}

export function parseCreatorTestSession(value: string | undefined, secret = signingSecret(), now = Date.now()): CreatorTestSession | null {
  if (!value) return null;
  const [body, signature, extra] = value.split(".");
  if (!body || !signature || extra) return null;
  const expected = createHmac("sha256", secret).update(body).digest();
  let received: Buffer;
  try {
    received = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<CreatorTestSession>;
    if (
      typeof payload.creatorId !== "string" ||
      typeof payload.creatorEmail !== "string" ||
      typeof payload.targetId !== "string" ||
      typeof payload.targetEmail !== "string" ||
      typeof payload.expiresAt !== "number" ||
      payload.expiresAt <= now
    ) return null;
    return payload as CreatorTestSession;
  } catch {
    return null;
  }
}

export async function setCreatorTestSession(payload: Omit<CreatorTestSession, "expiresAt">) {
  const store = await cookies();
  store.set(CREATOR_TEST_COOKIE, sealCreatorTestSession({ ...payload, expiresAt: Date.now() + SESSION_SECONDS * 1000 }), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_SECONDS,
  });
}

export async function clearCreatorTestSession() {
  const store = await cookies();
  store.delete(CREATOR_TEST_COOKIE);
}

export async function creatorTestSessionForUser(userId: string): Promise<CreatorTestSession | null> {
  const store = await cookies();
  const session = parseCreatorTestSession(store.get(CREATOR_TEST_COOKIE)?.value);
  return session?.targetId === userId ? session : null;
}
