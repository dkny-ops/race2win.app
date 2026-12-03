import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authCookieOptions } from "./lib/supabase/cookie-options";

export async function proxy(request: NextRequest) {
  // Sibling subdomains are same-site, but must never be allowed to issue
  // authenticated mutations on behalf of a player. Enforce this before
  // refreshing or reading authentication cookies.
  const pathname = new URL(request.url).pathname;
  // Experimental game preview must never reach authenticated APIs or refresh sessions.
  if (process.env.VERCEL_ENV === "preview" && process.env.RTW_EXPERIMENT_PARENT_ORIGIN) {
    if (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY) return new NextResponse(null, {status: 503});
    if (!["GET", "HEAD"].includes(request.method)) return new NextResponse(null, {status: 403});
    if (/^\/experiment\/practice\/(race-to-win|flappy-race|jumping-race)$/.test(pathname) || /^\/(?:Race1\.mp3|Flappy10\.mp3|Music%201\.mp3|audio\/jumping-race-race\.mp3)$/.test(pathname)) return NextResponse.next();
    return new NextResponse(null, {status: 404});
  }
  if (pathname.startsWith("/api/") && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    if (request.headers.get("origin") !== new URL(request.url).origin) {
      return NextResponse.json({ message: "Forbidden" }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
  }
  // Cookie parsers collapse duplicates, which can let a parent-domain cookie
  // shadow a host-only session cookie. Never choose between ambiguous values.
  const cookieNames = new Set<string>();
  for (const item of (request.headers.get("cookie") ?? "").split(";")) {
    const name = item.split("=", 1)[0].trim();
    if (!/^(?:__Host-rtw-auth(?:-[A-Za-z0-9_-]+)?(?:\.\d+)?|__Host-rtw-otp-(?:email|next)|rtw-auth-dev(?:-[A-Za-z0-9_-]+)?(?:\.\d+)?|rtw-otp-(?:email|next)-dev|sb-[A-Za-z0-9_-]+-auth-token(?:-[A-Za-z0-9_-]+)?(?:\.\d+)?|rtw_otp_email|rtw_otp_next)$/.test(name)) continue;
    if (cookieNames.has(name)) {
      return NextResponse.json({ message: "Ambiguous session cookies" }, { status: 400, headers: { "Cache-Control": "no-store" } });
    }
    cookieNames.add(name);
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) return NextResponse.next({ request });

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, publishableKey, {
    cookieOptions: authCookieOptions,
    cookies: {
      getAll() { return request.cookies.getAll(); },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // Validates a signed token and refreshes cookies when necessary. Never use getSession for authorization.
  await supabase.auth.getClaims();
  return response;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|images/.*).*)"] };
