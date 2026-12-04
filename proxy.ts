import { createHmac, timingSafeEqual } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authCookieOptions } from "./lib/supabase/cookie-options";

export async function proxy(request: NextRequest) {
  // Sibling subdomains are same-site, but must never be allowed to issue
  // authenticated mutations on behalf of a player. Enforce this before
  // refreshing or reading authentication cookies.
  const pathname = new URL(request.url).pathname;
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
  // Navigation policy only: never grant authentication or API privileges.
  const navigationUrl = new URL(request.url);
  const onPlay = navigationUrl.origin === "https://play.racetowin.app";
  const safe = request.method === "GET" || request.method === "HEAD";
  const home = "https://www.racetowin.app";
  const entryName = "__Host-rtw-home-entry";
  const entryKey = process.env.RTW_ABUSE_HMAC_KEY;
  const pageNavigation = safe && !pathname.startsWith("/api/") &&
    (request.headers.get("sec-fetch-dest") === "document" || (request.headers.get("accept") ?? "").includes("text/html"));
  const redirectHome = () => {
    const redirect = NextResponse.redirect(home, 307);
    redirect.headers.set("Cache-Control", "private, no-store");
    return redirect;
  };
  if (onPlay && safe && pathname === "/") return redirectHome();
  let newEntry: string | undefined;
  if (onPlay && pageNavigation) {
    const sign = (expiry: string) => createHmac("sha256", entryKey!).update("rtw-home-navigation-v1:" + expiry).digest("hex");
    const raw = request.cookies.get(entryName)?.value ?? "";
    const [expiry, mac, extra] = raw.split(".");
    const valid = Boolean(entryKey && !extra && /^\d{13}$/.test(expiry ?? "") &&
      Number(expiry) > Date.now() && /^[a-f0-9]{64}$/.test(mac ?? "") &&
      timingSafeEqual(Buffer.from(mac, "hex"), Buffer.from(sign(expiry), "hex")));
    let fromHome = false;
    try { fromHome = new URL(request.headers.get("referer") ?? "").origin === home; } catch {}
    if (fromHome && entryKey && request.headers.get("sec-fetch-dest") !== "iframe") {
      const until = String(Date.now() + 8 * 60 * 60 * 1000);
      newEntry = until + "." + sign(until);
    } else {
      let internal = false;
      try { internal = new URL(request.headers.get("referer") ?? "").origin === navigationUrl.origin; } catch {}
      if (!valid || !internal || request.headers.get("sec-fetch-site") === "none") return redirectHome();
    }
  }
  const attachEntry = (response: NextResponse) => {
    if (newEntry) {
      response.cookies.set(entryName, newEntry, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 8 * 60 * 60 });
      response.headers.set("Cache-Control", "private, no-store");
    }
    return response;
  };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) return attachEntry(NextResponse.next({ request }));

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
  return attachEntry(response);
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|images/.*).*)"] };
