import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  turbopack: { root: process.cwd().replace(/[\\/]public-home$/, "") },
  async headers() {
    const adEnabled = process.env.PUBLIC_ADSTERRA_ENABLED === "true";
    const csp = adEnabled || (process.env.VERCEL_ENV === "preview" && process.env.RTW_EXPERIMENT_MONETAG_ENABLED === "true")
      ? "default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob: https:; font-src 'self' data: https://fonts.gstatic.com; media-src 'self'; connect-src 'self' https:; frame-src https:; worker-src 'none'"
      : "default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self'; connect-src 'self'; frame-src 'none'; worker-src 'none'";
    return [{ source: "/(.*)", headers: [
      { key: "Content-Security-Policy", value: process.env.VERCEL_ENV === "preview" && /^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(process.env.RTW_EXPERIMENT_GAME_ORIGIN ?? "") ? csp.replace("frame-src 'none'", "frame-src " + process.env.RTW_EXPERIMENT_GAME_ORIGIN) : csp },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
    ] }];
  },
};
export default config;
