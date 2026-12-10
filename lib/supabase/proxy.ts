import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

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
  const isAuthPage = path.startsWith("/auth");
  if (!user && path !== "/" && !isAuthPage && !path.startsWith("/api/health")) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/login";
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }
  if (user && isAuthPage) {
    const { data: membership } = await supabase.from("agency_memberships").select("role").eq("user_id", user.id).eq("status", "active").limit(1).maybeSingle();
    const url = request.nextUrl.clone();
    url.pathname = !membership ? "/onboarding" : membership.role === "worker" ? "/employee/dashboard" : membership.role === "client" ? "/client/dashboard" : "/agency/dashboard";
    return NextResponse.redirect(url);
  }
  return response;
}
