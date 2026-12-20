import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { createSecurityRequestId, logSecurityEvent } from "@/lib/observability/security-event";
import { authCookieOptions } from "@/lib/supabase/cookie-options";

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return NextResponse.json({ message: "Forbidden" }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  const requestId = createSecurityRequestId();
  const home = process.env.NODE_ENV === "development" ? "http://localhost:3001/" : "https://www.racetowin.app/";
  const response = NextResponse.redirect(home, 303);
  response.headers.set("Cache-Control", "no-store");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !publishableKey) return response;

  const supabase = createServerClient(url, publishableKey, {
    cookieOptions: authCookieOptions,
    cookies: {
      getAll() { return request.cookies.getAll(); },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  try {
    await supabase.auth.signOut();
  } catch {
    // Always return a neutral redirect. Supabase cookie removal still occurs when possible.
    logSecurityEvent({ eventType: "auth.sign_out.failed", route: "/api/auth/sign-out", requestId, reason: "provider_rejected", status: 303 });
  }

  return response;
}
