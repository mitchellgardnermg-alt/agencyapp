import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { homeForRole } from "@/lib/paths";
import { isPublicInstallPath } from "@/lib/public-paths";

const OPEN_PATHS = new Set(["/", "/privacy", "/terms", "/dpa", "/auth/login", "/auth/sign-up", "/auth/forgot-password", "/auth/callback", "/auth/reset-password"]);
const PUBLIC_PAGES = new Set(["/", "/privacy", "/terms", "/dpa"]);
const MACHINE_API = ["/api/cron/", "/api/stripe/webhook"];

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );
  const { data: { user } } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  const isOpen = OPEN_PATHS.has(path) || path.startsWith("/auth/") || isPublicInstallPath(path);

  if (!user && path.startsWith("/api")) {
    if (MACHINE_API.some((prefix) => path.startsWith(prefix))) return response;
    return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  }
  if (!user && !isOpen) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/login";
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }
  if (!user) return response;

  const { data: membership } = await supabase
    .from("agency_memberships")
    .select("role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  const home = homeForRole(membership?.role);

  if (path === "/" || path === "/auth/login" || path === "/auth/sign-up") {
    const url = request.nextUrl.clone();
    url.pathname = home;
    url.search = "";
    return NextResponse.redirect(url);
  }
  const creatorPath = path === "/creator" || path.startsWith("/creator/");
  if (!membership && path !== "/onboarding" && !creatorPath && !PUBLIC_PAGES.has(path) && !isPublicInstallPath(path) && !path.startsWith("/auth/") && !path.startsWith("/api")) {
    const url = request.nextUrl.clone();
    url.pathname = "/onboarding";
    return NextResponse.redirect(url);
  }
  if (membership && path === "/onboarding") {
    const url = request.nextUrl.clone();
    url.pathname = home;
    return NextResponse.redirect(url);
  }
  if (membership?.role === "worker" && (path.startsWith("/agency") || path.startsWith("/client"))) {
    return NextResponse.redirect(new URL("/employee/dashboard", request.url));
  }
  if (membership?.role === "client" && (path.startsWith("/agency") || path.startsWith("/employee"))) {
    return NextResponse.redirect(new URL("/client/dashboard", request.url));
  }
  if (membership && membership.role !== "worker" && membership.role !== "client" && (path.startsWith("/employee") || path.startsWith("/client"))) {
    return NextResponse.redirect(new URL("/agency/dashboard", request.url));
  }
  return response;
}
