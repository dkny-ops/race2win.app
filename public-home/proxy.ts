import { NextResponse, type NextRequest } from "next/server";

// The former application stored login cookies on www. Remove only known
// authentication cookies before any advertising can be enabled on this host.
export function proxy(request: NextRequest) {
  const url = new URL(request.url);
  const safeMethod = request.method === "GET" || request.method === "HEAD";
  if (!safeMethod && !(request.method === "POST" && url.pathname === "/api/ad-consent")) {
    return new NextResponse(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  const protectedPage = /^\/(?:rules|faq|legal|about|contact|leaderboard|scores|profile|games|sign-in|admin)(?:\/|$)/.test(url.pathname);
  const names = new Set<string>();
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const name = part.split("=", 1)[0].trim();
    if (/^(?:sb-[A-Za-z0-9_-]+-auth-token(?:-[A-Za-z0-9_-]+)?(?:\.\d+)?|__Host-rtw-auth(?:-[A-Za-z0-9_-]+)?(?:\.\d+)?|__Host-rtw-otp-(?:email|next)|rtw_otp_email|rtw_otp_next)$/.test(name)) names.add(name);
  }
  let internal = false;
  try { internal = new URL(request.headers.get("referer") ?? "").origin === "https://www.racetowin.app"; } catch {}
  const pagePath = url.pathname !== "/" && !/^\/(?:api|_next)(?:\/|$)/.test(url.pathname) && !/\.[a-z0-9]+$/i.test(url.pathname);
  const response = safeMethod && pagePath
    ? NextResponse.redirect(internal && protectedPage && request.headers.get("sec-fetch-site") !== "none"
      ? new URL(url.pathname + url.search, "https://play.racetowin.app")
      : new URL("/", "https://www.racetowin.app"))
    : NextResponse.next();
  if (safeMethod && pagePath) response.headers.set("Cache-Control", "private, no-store");
  if (names.size) {
    response.headers.set("Cache-Control", "private, no-store");
    for (const name of names) {
      response.headers.append("Set-Cookie", `${name}=; Path=/; Max-Age=0; Secure; SameSite=Lax`);
      if (!name.startsWith("__Host-")) response.headers.append("Set-Cookie", `${name}=; Path=/; Domain=racetowin.app; Max-Age=0; Secure; SameSite=Lax`);
    }
  }
  return response;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|images/|icons/).*)"] };
