import { NextResponse, type NextRequest } from "next/server";
import { getVerifiedPlayerId, NO_STORE_HEADERS } from "@/lib/competition/server";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import { isGameAccessHeld } from "@/lib/security/auth-401-review";

export const runtime = "nodejs";
const games = new Set(["race-to-win", "flappy-race", "jumping-race"]);
const unavailable = () => NextResponse.json({ message: "Chances temporarily unavailable." }, { status: 503, headers: NO_STORE_HEADERS });
export async function GET(request: NextRequest) {
  const game = request.nextUrl.searchParams.get("game");
  if (!game || !games.has(game) || [...request.nextUrl.searchParams.keys()].some(key => key !== "game") || request.nextUrl.searchParams.getAll("game").length !== 1) {
    return NextResponse.json({ message: "Invalid game." }, { status: 400, headers: NO_STORE_HEADERS });
  }
  try {
    const playerId = await getVerifiedPlayerId();
    if (!playerId) return NextResponse.json({ message: "Sign in to view chances." }, { status: 401, headers: NO_STORE_HEADERS });
    if (!isAdminConfigured()) return unavailable();
    if (await isGameAccessHeld(playerId)) return NextResponse.json({ message: "Chances unavailable." }, { status: 403, headers: NO_STORE_HEADERS });
    const { data, error } = await createAdminClient().rpc("referral_game_chances", { p_player: playerId, p_game: game });
    if (error || !data || typeof data !== "object") return unavailable();
    const { freeRemaining, bonusRemaining, referralBonuses, resetAt } = data as Record<string, unknown>;
    if (!Number.isSafeInteger(freeRemaining) || Number(freeRemaining) < 0 || Number(freeRemaining) > 5 ||
        !Number.isSafeInteger(bonusRemaining) || Number(bonusRemaining) < 0 ||
        !Number.isSafeInteger(referralBonuses) || Number(referralBonuses) < 0 || Number(referralBonuses) > 5 ||
        typeof resetAt !== "string" || !Number.isFinite(Date.parse(resetAt))) return unavailable();
    return NextResponse.json({ freeRemaining, bonusRemaining, referralBonuses, resetAt }, { headers: NO_STORE_HEADERS });
  } catch { return unavailable(); }
}
