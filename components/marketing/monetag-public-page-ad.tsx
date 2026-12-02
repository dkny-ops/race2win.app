"use client";

import { usePathname } from "next/navigation";

const MONETAG_PATHS = new Set([
  "/leaderboard",
  "/games/jumping-race/scores",
]);

export function MonetagPublicPageAd() {
  const pathname = usePathname();
  const path = pathname.replace(/\/$/, "") || "/";
  if (path === "/") {
    return (
      <iframe
        title="Monetag In-Page Push advertisement"
        src="https://ads.racetowin.app/monetag-in-page-push/"
        sandbox="allow-scripts allow-same-origin allow-popups"
        referrerPolicy="no-referrer"
        loading="lazy"
        style={{ display: "block", width: "100%", maxWidth: 728, height: 360, border: 0, margin: "12px auto" }}
      />
    );
  }

  if (!MONETAG_PATHS.has(path)) return null;

  return (
    <iframe
      title="Monetag advertisement"
      src="https://ads.racetowin.app/monetag/"
      sandbox="allow-scripts allow-same-origin allow-popups"
      referrerPolicy="no-referrer"
      loading="lazy"
      style={{ display: "block", width: "100%", maxWidth: 728, height: 300, border: 0, margin: "12px auto" }}
    />
  );
}
