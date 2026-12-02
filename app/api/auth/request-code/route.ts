import { NextResponse } from "next/server";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { createSecurityRequestId, logSecurityEvent } from "@/lib/observability/security-event";
import { safePostAuthPath } from "@/lib/auth/post-auth-path";
import { readBoundedJson } from "@/lib/competition/request-body";
import { verifyAdaptiveTurnstileToken } from "@/lib/security/turnstile";
import { consumeOtpAbuseLimit } from "@/lib/auth/otp-abuse";
import { otpEmailCookie, otpNextCookie } from "@/lib/supabase/cookie-options";

const GENERIC_MESSAGE = "If this email can receive a sign-in code, check your inbox shortly.";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function turnstileSecurityReason(turnstile: Awaited<ReturnType<typeof verifyAdaptiveTurnstileToken>>) {
  if (turnstile.status === "unavailable") {
    return turnstile.reason === "missing_configuration"
      ? "missing_configuration" as const
      : "turnstile_provider_unavailable" as const;
  }
  if (turnstile.status === "verified") return null;
  switch (turnstile.reason) {
    case "missing_token": return "turnstile_missing_token" as const;
    case "invalid_token": return "turnstile_invalid_token" as const;
    case "expired_or_reused": return "turnstile_token_reused" as const;
    case "action_mismatch": return "turnstile_action_mismatch" as const;
    case "hostname_mismatch": return "turnstile_hostname_mismatch" as const;
    default: return "turnstile_provider_rejected" as const;
  }
}

export async function POST(request: Request) {
  const requestId = createSecurityRequestId();
  let email = "";
  let nextPath = "/";
  let turnstileToken: unknown;
  let supabaseCaptchaToken: unknown;
  try {
    // Retains the upstream size limit while allowing two opaque CAPTCHA tokens.
    const body: unknown = await readBoundedJson(request, 8 * 1024);
    if (body === null) throw new Error("Invalid request body");
    if (typeof body !== "object" || !("participationAccepted" in body) || body.participationAccepted !== true) {
      return NextResponse.json({ message: "Accept the participation terms before requesting a code.", nextStep: false }, { status: 400, headers: { "Cache-Control": "no-store" } });
    }
    const candidate = typeof body === "object" && body !== null && "email" in body ? (body as { email?: unknown }).email : undefined;
    const nextCandidate = typeof body === "object" && body !== null && "next" in body ? (body as { next?: unknown }).next : undefined;
    turnstileToken = typeof body === "object" && body !== null && "turnstileToken" in body ? (body as { turnstileToken?: unknown }).turnstileToken : undefined;
    supabaseCaptchaToken = typeof body === "object" && body !== null && "supabaseCaptchaToken" in body ? (body as { supabaseCaptchaToken?: unknown }).supabaseCaptchaToken : undefined;
    if (typeof candidate === "string") email = candidate.trim().toLowerCase();
    nextPath = safePostAuthPath(nextCandidate);
  } catch {
    logSecurityEvent({ eventType: "auth.request_code.rejected", route: "/api/auth/request-code", requestId, reason: "invalid_request", status: 202 });
    return NextResponse.json({ message: GENERIC_MESSAGE, nextStep: false }, { status: 202, headers: { "Cache-Control": "no-store" } });
  }

  let requestAccepted = false;
  if (!EMAIL_PATTERN.test(email) || email.length > 320) {
    logSecurityEvent({ eventType: "auth.request_code.rejected", route: "/api/auth/request-code", requestId, reason: "invalid_request", status: 202 });
  } else {
    const turnstile = await verifyAdaptiveTurnstileToken(turnstileToken);
    if (turnstile.status === "verified") {
      logSecurityEvent({ eventType: "auth.request_code.verified", route: "/api/auth/request-code", requestId, reason: "turnstile_verified", status: 202 });
    }
    // Siteverify consumes its token. Supabase Auth receives another fresh one.
    const hasIndependentSupabaseToken = typeof supabaseCaptchaToken === "string"
      && supabaseCaptchaToken.trim().length > 0
      && supabaseCaptchaToken.length <= 2048
      && supabaseCaptchaToken !== turnstileToken;
    if (turnstile.status !== "verified" || !hasIndependentSupabaseToken) {
      // A missing second token is distinct from a failed Siteverify decision.
      // Only these fixed categories reach server logs; opaque token values do not.
      const reason = !hasIndependentSupabaseToken
        ? "turnstile_missing_token"
        : turnstileSecurityReason(turnstile) ?? "turnstile_provider_rejected";
      logSecurityEvent({ eventType: "auth.request_code.rejected", route: "/api/auth/request-code", requestId, reason, status: 202 });
    } else if (!isSupabaseConfigured()) {
      logSecurityEvent({ eventType: "auth.request_code.failed", route: "/api/auth/request-code", requestId, reason: "missing_configuration", status: 202 });
    } else {
      try {
        const quota = await consumeOtpAbuseLimit("otp_request", email);
        if (quota !== "allowed") {
          logSecurityEvent({ eventType: "auth.request_code.rejected", route: "/api/auth/request-code", requestId, reason: quota === "blocked" ? "rate_limited" : "database_operation_failed", status: quota === "blocked" ? 429 : 503 });
          return NextResponse.json({ message: quota === "blocked" ? "Please wait a minute before requesting another code." : "Verification temporarily unavailable. Try again shortly.", nextStep: false }, { status: quota === "blocked" ? 429 : 503, headers: { "Cache-Control": "no-store", "Retry-After": "60", "X-Request-Id": requestId } });
        }
        const supabase = await createClient();
        const { error } = await supabase.auth.signInWithOtp({
          email,
          options: {
            shouldCreateUser: true,
            captchaToken: supabaseCaptchaToken as string,
          },
        });
        requestAccepted = !error;
        if (error) logSecurityEvent({ eventType: "auth.request_code.failed", route: "/api/auth/request-code", requestId, reason: "supabase_otp_rejected", status: 202 });
      } catch {
        // Provider details and recipient state stay private.
        logSecurityEvent({ eventType: "auth.request_code.failed", route: "/api/auth/request-code", requestId, reason: "supabase_otp_rejected", status: 202 });
      }
    }
  }

  const response = NextResponse.json({ message: GENERIC_MESSAGE, nextStep: requestAccepted }, { status: 202, headers: { "Cache-Control": "no-store", "X-Request-Id": requestId } });
  if (requestAccepted) {
    response.cookies.set(otpEmailCookie, email, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 600, path: "/" });
    response.cookies.set(otpNextCookie, nextPath, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 600, path: "/" });
  }
  return response;
}
