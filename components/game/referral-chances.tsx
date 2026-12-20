"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { claimPendingReferral } from "@/lib/game/referral-claim-client";
import { ShareBonusPrompt } from "./share-bonus-prompt";

type Chances = { freeRemaining: number; bonusRemaining: number };
export function useReferralChances(game: "race-to-win" | "flappy-race" | "jumping-race", enabled = true) {
  const [chances, setChances] = useState<Chances | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const controller = new AbortController();
    async function refresh() {
      try {
        // Client session presence only avoids unnecessary guest requests.
        // The API continues to verify identity and enforce all ticket rules.
        const { data: { session } } = await createClient().auth.getSession();
        if (!alive) return;
        if (!session) { setChances(null); return; }
        await claimPendingReferral();
        if (!alive) return;
        const response = await fetch(`/api/referrals/chances?game=${encodeURIComponent(game)}`, { cache: "no-store", credentials: "same-origin", signal: controller.signal });
        if (!response.ok) { if (alive) setChances(null); return; }
        const data: unknown = await response.json();
        if (!data || typeof data !== "object" || !("freeRemaining" in data) || !("bonusRemaining" in data) ||
          typeof data.freeRemaining !== "number" || !Number.isInteger(data.freeRemaining) || data.freeRemaining < 0 || data.freeRemaining > 5 ||
          typeof data.bonusRemaining !== "number" || !Number.isSafeInteger(data.bonusRemaining) || data.bonusRemaining < 0) {
          if (alive) setChances(null); return;
        }
        if (alive) setChances({ freeRemaining: data.freeRemaining, bonusRemaining: data.bonusRemaining });
      } catch { if (alive) setChances(null); }
    }
    void refresh();
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 15000);
    return () => { alive = false; controller.abort(); window.clearInterval(timer); window.removeEventListener("focus", onVisible); document.removeEventListener("visibilitychange", onVisible); };
  }, [game, enabled]);
  return chances;
}
export function ReferralChances({ game }: { game: "race-to-win" | "flappy-race" | "jumping-race" }) {
  const chances = useReferralChances(game);
  return chances ? <div aria-live="polite"><p>TICKETS: {chances.freeRemaining + chances.bonusRemaining} · FREE: {chances.freeRemaining}/5 · BONUS: {chances.bonusRemaining}</p>{chances.freeRemaining === 0 ? <ShareBonusPrompt /> : null}</div> : null;
}
