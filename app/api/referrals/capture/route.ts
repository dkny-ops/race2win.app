import { createHash, randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import { getVerifiedUserContext } from "@/lib/supabase/server";
import { referralCaptureCookie } from "@/lib/supabase/cookie-options";

const destinations: Record<string, string> = {
  "race-to-win": "/games/race-to-win",
  "flappy-race": "/games/flappy-race",
  "jumping-race": "/games/jumping-race",
  "sign-in": "/sign-in",
};
const hash = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

export async function GET(request: NextRequest) {
  const target = destinations[request.nextUrl.searchParams.get("game") ?? ""] ?? "/games/race-to-win";
  const response = NextResponse.redirect(new URL(target, request.url), 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  const code = request.nextUrl.searchParams.get("ref") ?? "";
  if (!/^[A-Za-z0-9_-]{32}$/.test(code)) return response;
  const unavailable = () => new NextResponse("Referral temporarily unavailable. Please reload and try again.", {
    status: 503, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "Retry-After": "30" },
  });
  if (!isAdminConfigured()) return unavailable();
  try {
    // Already registered players are never attributed by a later click.
    if (await getVerifiedUserContext()) return response;
    const capture = randomBytes(32).toString("base64url");
    const { data, error } = await createAdminClient().rpc("referral_capture_game_code", { p_code_hash: hash(code), p_capture_hash: hash(capture) });
    if (error) return unavailable();
    if (data === true) response.cookies.set(referralCaptureCookie, capture, {
      httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 7 * 24 * 60 * 60,
    });
  } catch {
    // Do not silently lose attribution before a new account is registered.
    return unavailable();
  }
  return response;
}
