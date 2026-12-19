import { NextResponse, type NextRequest } from "next/server";

// Only the protected first-party origin may read this deliberately minimal
// preference. It never returns the cookies, player identity, or credentials.
export function GET(request: NextRequest) {
  const origin = request.headers.get("origin");
  const allowedOrigin = process.env.NODE_ENV === "development" ? "http://localhost:3000" : "https://play.racetowin.app";
  if (origin !== allowedOrigin) return new NextResponse(null, { status: 403, headers: { "Cache-Control": "no-store" } });
  const consent = request.cookies.get("__Host-rtw-ad-consent")?.value;
  const enabled = process.env.PUBLIC_ADSTERRA_ENABLED === "true";
  const legacyAuthCookie = /^(?:sb-[A-Za-z0-9_-]+-auth-token(?:-[A-Za-z0-9_-]+)?(?:\.\d+)?|__Host-rtw-auth(?:-[A-Za-z0-9_-]+)?(?:\.\d+)?|__Host-rtw-otp-(?:email|next)|rtw_otp_email|rtw_otp_next)$/;
  const oldSessionPresent = request.cookies.getAll().some(({ name }) => legacyAuthCookie.test(name));
  const gpc = request.headers.get("sec-gpc") === "1";
  const automatic = request.headers.get("x-vercel-ip-country") === "US" && !gpc;
  const privacy = !enabled || oldSessionPresent ? "unknown" : gpc || consent === "no" ? "opted-out" : consent === "yes" || (automatic && consent !== "no") ? "allowed" : "unknown";
  return NextResponse.json({ privacy }, { headers: { "Access-Control-Allow-Origin": allowedOrigin, "Access-Control-Allow-Credentials": "true", "Cache-Control": "no-store, private", "Vary": "Origin, Cookie, Sec-GPC" } });
}
