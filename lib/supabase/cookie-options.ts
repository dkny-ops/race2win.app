// The __Host- prefix prevents sibling subdomains from setting a cookie for
// this name. A new storage key deliberately requires a fresh sign-in.
export const authCookieOptions = process.env.NODE_ENV === "production"
  ? { name: "__Host-rtw-auth", secure: true, path: "/", sameSite: "lax" as const }
  : { name: "rtw-auth-dev", path: "/", sameSite: "lax" as const };

export const otpEmailCookie = process.env.NODE_ENV === "production" ? "__Host-rtw-otp-email" : "rtw-otp-email-dev";
export const otpNextCookie = process.env.NODE_ENV === "production" ? "__Host-rtw-otp-next" : "rtw-otp-next-dev";

export const referralCaptureCookie = process.env.NODE_ENV === "production" ? "__Host-rtw-ref-capture" : "rtw-ref-capture-dev";
