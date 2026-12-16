"use client";
import { useEffect, useState } from "react";
import { ReferralSignInLink } from "@/components/game/referral-sign-in-link";

export function HomeIdentity({ mobile = false }: { mobile?: boolean }) {
  const [username, setUsername] = useState<string | null>(null);
  const origin = process.env.NODE_ENV === "development" ? "http://localhost:3000" : "https://play.racetowin.app";
  useEffect(() => {
    let active = true;
    let sequence = 0;
    async function refresh() {
      const current = ++sequence;
      try {
        const response = await fetch(`${origin}/api/public-home-identity`, { credentials: "include", cache: "no-store" });
        const data: unknown = response.ok ? await response.json() : null;
        if (active && current === sequence) setUsername(data && typeof data === "object" && "username" in data && typeof data.username === "string" ? data.username : null);
      } catch { if (active && current === sequence) setUsername(null); }
    }
    void refresh();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 15000);
    const focus = () => { if (document.visibilityState === "visible") void refresh(); };
    window.addEventListener("focus", focus); document.addEventListener("visibilitychange", focus);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("focus", focus); document.removeEventListener("visibilitychange", focus); };
  }, [origin]);
  if (!username) return <ReferralSignInLink className={mobile ? "mobile-header-sign-in" : "button button--text"}>SIGN IN</ReferralSignInLink>;
  return <a className={`username-badge ${mobile ? "mobile-header-sign-in" : "button button--text"}`} href={`${origin}/profile`} aria-label="Open player profile">{username}</a>;
}
