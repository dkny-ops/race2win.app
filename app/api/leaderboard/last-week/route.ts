import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { currentNewYorkTournamentWeek } from "@/lib/competition/scores";
import { WEEKLY_PRIZE_FIRST_WEEK } from "@/lib/competition/weekly-prizes";
import { RACE_TO_WIN_GAME_SLUG } from "@/lib/routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const currentWeek = currentNewYorkTournamentWeek();
    const monday = new Date(currentWeek + "T12:00:00Z");
    monday.setUTCDate(monday.getUTCDate() - 7);
    const previousWeek = monday.toISOString().slice(0, 10);
    if (previousWeek < WEEKLY_PRIZE_FIRST_WEEK) return NextResponse.json({ tournamentWeek: previousWeek, entries: [] }, { headers: { "Cache-Control": "private, no-store" } });
    const { data, error } = await createAdminClient().rpc("rtw_read_official_last_week_winners", { p_game_slug: RACE_TO_WIN_GAME_SLUG, p_week: previousWeek });
    if (error || !Array.isArray(data)) throw new Error("Winners unavailable");
    return NextResponse.json({ tournamentWeek: previousWeek, entries: data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ message: "Previous week prizes unavailable." }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  }
}
