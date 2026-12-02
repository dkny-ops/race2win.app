import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  turbopack: { root: process.cwd().replace(/[\\/]public-home$/, "") },
  async redirects() {
    return ["/rules", "/faq", "/legal/:path*", "/about", "/contact", "/leaderboard", "/scores", "/profile", "/games", "/games/:path*", "/sign-in", "/sign-in/:path*", "/admin/:path*"].map((source) => ({
      source, destination: `https://play.racetowin.app${source}`, permanent: false,
    }));
  },
  async headers() {
    const adEnabled = process.env.PUBLIC_ADSTERRA_ENABLED === "true";
    const csp = adEnabled
      ? "default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://bauval.org https://cdn.cloudpiko.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://bauval.org https://cdn.cloudpiko.com https://mamshirt.com https://portalfluently.com https://static.nresystems.com; font-src 'self' data:; media-src 'self'; connect-src 'self' https://bauval.org https://cdn.cloudpiko.com https://mamshirt.com https://portalfluently.com https://static.nresystems.com; frame-src https://bauval.org https://cdn.cloudpiko.com https://mamshirt.com https://portalfluently.com https://static.nresystems.com; worker-src 'none'"
      : "default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self'; connect-src 'self'; frame-src 'none'; worker-src 'none'";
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
