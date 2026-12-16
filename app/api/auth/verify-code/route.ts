import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { createSecurityRequestId, logSecurityEvent } from "@/lib/observability/security-event";
import { safePostAuthPath } from "@/lib/auth/post-auth-path";
import { readBoundedJson } from "@/lib/competition/request-body";
import { consumeOtpAbuseLimit } from "@/lib/auth/otp-abuse";
import { authCookieOptions, otpEmailCookie, otpNextCookie, referralCaptureCookie } from "@/lib/supabase/cookie-options";

const OTP_PATTERN = /^\d{6}$/;
const INVALID_CODE_MESSAGE = "That code is invalid or expired. Request a new code and try again.";

export async function POST(request: NextRequest) {
  const requestId = createSecurityRequestId();
  let token = "";
  try {
    const body: unknown = await readBoundedJson(request);
    if (typeof body === "object" && body !== null && "token" in body) {
      const candidate = (body as { token?: unknown }).token;
      if (typeof candidate === "string") token = candidate.trim();
    }
  } catch { /* Return the same safe error below. */ }

  const email = request.cookies.get(otpEmailCookie)?.value;
  const nextPath = safePostAuthPath(request.cookies.get(otpNextCookie)?.value);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!email || !url || !publishableKey || !OTP_PATTERN.test(token)) {
    logSecurityEvent({ eventType: "auth.verify_code.rejected", route: "/api/auth/verify-code", requestId, reason: "invalid_request", status: 400 });
    return NextResponse.json({ message: INVALID_CODE_MESSAGE }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  const quota = await consumeOtpAbuseLimit("otp_verify", email);
  if (quota !== "allowed") {
    const status = quota === "blocked" ? 429 : 503;
    logSecurityEvent({ eventType: "auth.verify_code.rejected", route: "/api/auth/verify-code", requestId, reason: quota === "blocked" ? "rate_limited" : "database_operation_failed", status });
    return NextResponse.json({ message: quota === "blocked" ? "Please wait a minute before trying again." : "Verification temporarily unavailable. Try again shortly." }, { status, headers: { "Cache-Control": "no-store", "Retry-After": "60" } });
  }

  const response = NextResponse.json({ nextPath }, { headers: { "Cache-Control": "no-store" } });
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

  let verifiedUserId: string | undefined;
  try {
    const { data, error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
    if (error) throw error;
    verifiedUserId = data?.user?.id;
  } catch {
    logSecurityEvent({ eventType: "auth.verify_code.failed", route: "/api/auth/verify-code", requestId, reason: "provider_rejected", status: 400 });
    return NextResponse.json({ message: INVALID_CODE_MESSAGE }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  const referral = request.cookies.get(referralCaptureCookie)?.value;
  if (verifiedUserId && referral && /^[A-Za-z0-9_-]{43}$/.test(referral)) {
    try {
      const { createHash } = await import("node:crypto");
      const { createAdminClient, isAdminConfigured } = await import("@/lib/supabase/admin");
      if (!isAdminConfigured()) throw new Error("Referral unavailable");
      const captureHash = createHash("sha256").update(referral, "utf8").digest("hex");
      const { data, error } = await createAdminClient().rpc("referral_claim_game_capture", { p_player: verifiedUserId, p_capture_hash: captureHash });
      if (!error && (data === "attached" || data === "invalid")) response.cookies.set(referralCaptureCookie, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
    } catch { /* Authentication remains successful; the capture may be retried. */ }
  }
  response.cookies.set(otpEmailCookie, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 0, path: "/" });
  response.cookies.set(otpNextCookie, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 0, path: "/" });
  return response;
}
