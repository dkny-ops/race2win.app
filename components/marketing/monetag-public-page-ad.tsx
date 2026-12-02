"use client";

import { usePathname } from "next/navigation";

const MONETAG_PATHS = new Set([
  "/",
  "/leaderboard",
  "/scores",
  "/games/jumping-race/scores",
]);

export function MonetagPublicPageAd() {
  const pathname = usePathname();
  if (!MONETAG_PATHS.has(pathname.replace(/\/$/, "") || "/")) return null;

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
