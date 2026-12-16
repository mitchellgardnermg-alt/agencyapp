const RESERVED = new Set(["/auth/callback", "/signin-with-chatgpt", "/signout-with-chatgpt"]);

export function safeNextPath(value: string | null | undefined, fallback = "/agency/dashboard"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  let url: URL;
  try {
    url = new URL(value, "https://app.local");
  } catch {
    return fallback;
  }
  if (url.origin !== "https://app.local") return fallback;
  if (RESERVED.has(url.pathname)) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}

export function homeForRole(role: string | null | undefined): string {
  if (role === "worker") return "/employee/dashboard";
  if (role === "client") return "/client/dashboard";
  if (role === "owner" || role === "admin" || role === "scheduler" || role === "finance") return "/agency/dashboard";
  return "/onboarding";
}

export function pathAllowedForRole(path: string, role: string | null | undefined): boolean {
  const pathname = path.split("?")[0] ?? path;
  if (pathname === "/app" || pathname.startsWith("/app/")) return true;
  if (pathname === "/creator" || pathname.startsWith("/creator/")) return true;
  if (pathname === "/privacy" || pathname === "/terms" || pathname === "/dpa") return true;
  if (pathname.startsWith("/auth/reset-password") || pathname.startsWith("/auth/forgot-password")) return true;
  if (!role) return pathname.startsWith("/onboarding");
  if (role === "worker") return pathname.startsWith("/employee");
  if (role === "client") return pathname.startsWith("/client");
  return pathname.startsWith("/agency");
}
