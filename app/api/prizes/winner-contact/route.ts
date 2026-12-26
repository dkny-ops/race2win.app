import { WEEKLY_PRIZE_FIRST_WEEK, weeklyPrizeCentsForRank } from "@/lib/competition/weekly-prizes";
import { NextResponse } from "next/server";
import { getVerifiedPlayerId, getWhatsAppClaimUrl, NO_STORE_HEADERS } from "@/lib/competition/server";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";

export const runtime = "nodejs";
const names = { "race-to-win": "Race To Win", "flappy-race": "FlappyRace", "jumping-race": "Jumping Race" } as const;
type Game = keyof typeof names;
type Claim = { game: Game; gameName: string; week: string; rankPosition: number; prizeCents: number; whatsappUrl: string };
const empty = { eligible: false, claims: [], paymentWhatsappUrl: null };

export async function GET() {
  try {
    const playerId = await getVerifiedPlayerId();
    if (!playerId) return NextResponse.json(empty, { status: 401, headers: NO_STORE_HEADERS });
    if (!isAdminConfigured()) return NextResponse.json(empty, { headers: NO_STORE_HEADERS });

    const admin = createAdminClient();
    const [{ data: state, error }, { data: profile, error: profileError }] = await Promise.all([
      admin.rpc("rtw_weekly_prize_contacts", { p_player: playerId }),
      admin.from("profiles").select("username").eq("user_id", playerId).maybeSingle(),
    ]);
    if (error || profileError || !state || !Array.isArray(state.claims)) return NextResponse.json(empty, { status: 503, headers: NO_STORE_HEADERS });
    const claims: Claim[] = [];
    for (const row of state.claims as unknown[]) {
      if (!row || typeof row !== "object") continue;
      const c = row as Record<string, unknown>;
      if (typeof c.game !== "string" || !Object.hasOwn(names, c.game) ||
          typeof c.week !== "string" || !/^20\d{2}-\d{2}-\d{2}$/.test(c.week) || c.week < WEEKLY_PRIZE_FIRST_WEEK ||
          typeof c.rankPosition !== "number" || ![1,2,3].includes(c.rankPosition) ||
          c.prizeCents !== weeklyPrizeCentsForRank(c.rankPosition)) continue;
      const game = c.game as Game;
      const gameName = names[game];
      const whatsappUrl = getWhatsAppClaimUrl(profile?.username ?? undefined, gameName, { week: c.week, rank: c.rankPosition });
      if (!whatsappUrl) continue;
      claims.push({ game, gameName, week: c.week, rankPosition: c.rankPosition, prizeCents: c.prizeCents as number, whatsappUrl });
    }
    const paymentWhatsappUrl = state.paymentReady === true
      ? getWhatsAppClaimUrl(profile?.username ?? undefined, "Race To Win", { payment: true }) : null;
    return NextResponse.json({ eligible: claims.length > 0 || Boolean(paymentWhatsappUrl), claims, paymentWhatsappUrl }, { headers: NO_STORE_HEADERS });
  } catch { return NextResponse.json(empty, { status: 503, headers: NO_STORE_HEADERS }); }
}
