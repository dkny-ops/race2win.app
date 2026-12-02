import { NextResponse, type NextRequest } from "next/server";

// The former application stored login cookies on www. Remove only known
// authentication cookies before any advertising can be enabled on this host.
export function proxy(request: NextRequest) {
  const names = new Set<string>();
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const name = part.split("=", 1)[0].trim();
    if (/^(?:sb-[A-Za-z0-9_-]+-auth-token(?:-[A-Za-z0-9_-]+)?(?:\.\d+)?|__Host-rtw-auth(?:-[A-Za-z0-9_-]+)?(?:\.\d+)?|__Host-rtw-otp-(?:email|next)|rtw_otp_email|rtw_otp_next)$/.test(name)) names.add(name);
  }
  const response = NextResponse.next();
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
