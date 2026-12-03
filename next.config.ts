import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Deliberately allow only the external origins used by Supabase and
  // Cloudflare Turnstile. Inline styles are required by existing React game
  // overlays; scripts remain restricted to the app and Turnstile.
  { key: "Content-Security-Policy", value: "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self'; connect-src 'self' https://*.supabase.co https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; worker-src 'self' blob:" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  async headers() {
    const parent = process.env.RTW_EXPERIMENT_PARENT_ORIGIN;
    const preview = process.env.VERCEL_ENV === "preview" && parent && /^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(parent);
    if (!preview) return [{ source: "/(.*)", headers: securityHeaders }];
    return [{ source: "/((?!experiment/practice/(?:race-to-win|flappy-race|jumping-race)$).*)", headers: securityHeaders }, {
      source: "/experiment/practice/:game(race-to-win|flappy-race|jumping-race)",
      headers: securityHeaders.filter(h => h.key !== "X-Frame-Options").map(h => h.key === "Content-Security-Policy" ? {...h, value: h.value.replace("frame-ancestors 'none'", "frame-ancestors " + parent).replace("connect-src 'self' https://*.supabase.co https://challenges.cloudflare.com", "connect-src 'self'").replace("frame-src https://challenges.cloudflare.com", "frame-src 'none'") + "; sandbox allow-scripts allow-same-origin"} : h)
    }];
  },
};

export default nextConfig;
