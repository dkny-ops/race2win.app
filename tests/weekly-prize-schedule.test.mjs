import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

test("all public winner tables use the same 5/3/2 weekly prize schedule", async () => {
  const [schedule, race, flappy, jumping] = await Promise.all([
    read("lib/competition/weekly-prizes.ts"),
    read("components/scores/leaderboard-table.tsx"),
    read("components/scores/flappy-ranking.tsx"),
    read("app/games/jumping-race/scores/page.tsx"),
  ]);
  assert.match(schedule, /\[0, 500, 300, 200\]/);
  for (const source of [race, flappy, jumping]) {
    assert.match(source, /weeklyPrizeLabelForRank/);
  }
});

test("Race To Win owner validation uses the shared 5/3/2 schedule", async () => {
  const source = await read("app/api/admin/validate-winner-balance/route.ts");
  assert.match(source, /weeklyPrizeCentsForRank/);
  assert.doesNotMatch(source, /1500/);
});


test("database weekly prize allocation paths consume one 5/3/2 schedule", async () => {
  const migration = await read("supabase/migrations/20261225223149_unify_weekly_tournament_prize_schedule.sql");
  assert.match(migration, /SELECT CASE p_rank WHEN 1 THEN 500 WHEN 2 THEN 300 WHEN 3 THEN 200 ELSE NULL END/);
  const paths = {
    "private.rtw_prepare_previous_week_candidates": "c.rank_position",
    "public.rtw_admin_reject_winner_candidate": "candidate.rank_position",
    "public.rtw_generate_provisional_winners": "total.rank_position",
    "public.flappy_admin_allocate_prize": "c.effective_rank",
    "public.jr_admin_allocate_prize": "c.effective_rank",
    "public.flappy_player_winner_contact": "ec.effective_rank",
  };
  for (const [name, rank] of Object.entries(paths)) {
    const start = migration.indexOf("CREATE OR REPLACE FUNCTION " + name + "(");
    assert.notEqual(start, -1, name);
    const body = migration.slice(start, migration.indexOf("$function$;", start) + "$function$;".length);
    assert.ok(body.includes("private.weekly_tournament_prize_cents(" + rank + ")"), name);
    assert.doesNotMatch(body, /\b1500\b/, name);
  }
  assert.match(migration, /CREATE TRIGGER rtw_guard_weekly_tournament_prize_amount[\s\S]*BEFORE INSERT OR UPDATE OF status ON public\.provisional_winners/);
  assert.match(migration, /NEW\.amount_cents IS DISTINCT FROM expected/);
  assert.match(migration, /pg_temp\.rtw_prize_schedule_fixture/);
});

test("winner summaries and admin amount labels use the common frontend prize schedule", async () => {
  for (const file of [
    "app/api/prizes/winner-contact/route.ts",
    "components/game/other-game-admin-links.tsx",
    "app/admin/prize-review/page.tsx",
    "app/admin/prize-review/flappy-race/page.tsx",
    "app/admin/prize-review/jumping-race/page.tsx",
  ]) {
    const source = await read(file);
    assert.match(source, /weeklyPrize(?:Cents|Label)ForRank/, file);
    assert.doesNotMatch(source, /\[500,\s*300,\s*200\]|1\s*:\s*500,\s*2\s*:\s*300,\s*3\s*:\s*200|===\s*1\s*\?\s*500/, file);
  }
});
