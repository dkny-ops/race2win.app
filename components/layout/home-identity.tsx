"use client";
import { useEffect, useState } from "react";
import { ReferralSignInLink } from "@/components/game/referral-sign-in-link";

export function HomeIdentity({ mobile = false }: { mobile?: boolean }) {
  const [username, setUsername] = useState<string | null>(null);
  const [resolved, setResolved] = useState(false);
  const origin = process.env.NODE_ENV === "development" ? "http://localhost:3000" : "https://play.racetowin.app";
  useEffect(() => {
    let active = true;
    let sequence = 0;
    async function refresh() {
      const current = ++sequence;
      try {
        const response = await fetch(`${origin}/api/public-home-identity`, { credentials: "include", cache: "no-store" });
        if (!response.ok) return;
        const data: unknown = await response.json();
        if (!data || typeof data !== "object" || !("username" in data) || (data.username !== null && typeof data.username !== "string")) return;
        if (active && current === sequence) { setUsername(data.username); setResolved(true); }
      } catch { /* Keep the last confirmed state until the next retry. */ }
    }
    void refresh();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 15000);
    const focus = () => { if (document.visibilityState === "visible") void refresh(); };
    window.addEventListener("focus", focus); document.addEventListener("visibilitychange", focus);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("focus", focus); document.removeEventListener("visibilitychange", focus); };
  }, [origin]);
  if (!resolved) return null;
  if (!username) return <ReferralSignInLink className={mobile ? "mobile-header-sign-in" : "button button--text"}>SIGN IN</ReferralSignInLink>;
  return <a className={`username-badge ${mobile ? "mobile-header-sign-in" : "button button--text"}`} href={`${origin}/profile`} aria-label="Open player profile">{username}</a>;
}
