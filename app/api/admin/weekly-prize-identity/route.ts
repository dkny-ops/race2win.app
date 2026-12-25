import { NextResponse } from "next/server";
import { getAuthorizedPrizeAdmin } from "@/lib/security/prize-admin";
import { isUuid, NO_STORE_HEADERS, readBoundedJson } from "@/lib/competition/server";
import { parseFlappyWeek } from "@/lib/game/flappy/tournament";

export const runtime = "nodejs";
const games = new Set(["race-to-win", "flappy-race", "jumping-race"]);
const reply = (message: string, status: number) => NextResponse.json({ message }, { status, headers: NO_STORE_HEADERS });

async function handle(request: Request, confirm: boolean) {
  try {
    if (confirm && (request.headers.get("origin") !== new URL(request.url).origin || request.headers.get("sec-fetch-site") === "cross-site")) return reply("Unavailable", 403);
    const auth = await getAuthorizedPrizeAdmin();
    if (!auth) return reply("Not found", 404);
    const input: unknown = confirm ? await readBoundedJson(request) : Object.fromEntries(new URL(request.url).searchParams);
    if (!input || typeof input !== "object" || Array.isArray(input)) return reply("Invalid request", 400);
    const b = input as Record<string, unknown>;
    const week = parseFlappyWeek(b.week);
    if (Object.keys(b).length !== (confirm ? 4 : 3) || !week || !isUuid(b.playerId) ||
        typeof b.game !== "string" || !games.has(b.game) ||
        (confirm && b.confirmedManualMatch !== true)) return reply("Invalid weekly prize confirmation", 400);
    const { data, error } = await auth.admin.rpc("rtw_weekly_prize_identity", {
      p_actor: auth.context.userId, p_game: b.game, p_week: week, p_player: b.playerId, p_confirm: confirm
    });
    if (error || !data || typeof data !== "object" || typeof data.verified !== "boolean" || typeof data.eligible !== "boolean" ||
        (confirm && (!data.eligible || !data.verified))) return reply("Verification unavailable", 409);
    return NextResponse.json({ eligible: data.eligible, verified: data.verified, checkedAt: data.checkedAt ?? null }, { headers: NO_STORE_HEADERS });
  } catch { return reply("Unavailable", 503); }
}
export async function GET(request: Request) { return handle(request, false); }
export async function POST(request: Request) { return handle(request, true); }
