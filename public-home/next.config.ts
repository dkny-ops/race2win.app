import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  turbopack: { root: process.cwd().replace(/[\\/]public-home$/, "") },
  async headers() {
    const adEnabled = process.env.PUBLIC_ADSTERRA_ENABLED === "true";
    const csp = adEnabled
      ? "default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob: https:; font-src 'self' data: https://fonts.gstatic.com; media-src 'self'; connect-src 'self' https:; frame-src https:; worker-src 'none'"
      : `default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self'; connect-src 'self' https://play.racetowin.app${process.env.NODE_ENV === "development" ? " http://localhost:3000" : ""}; frame-src 'none'; worker-src 'none'`;
    return [{ source: "/(.*)", headers: [
      { key: "Content-Security-Policy", value: csp },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
    ] }];
  },
};
export default config;
