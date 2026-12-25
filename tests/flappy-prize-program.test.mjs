import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Flappy prize program keeps post-activation-only scoring, exact awards, RLS and no automatic payments", async () => {
  const sql = await read("supabase/migrations/20261026222128_flappy_real_prize_program.sql");
  for (const table of ["flappy_prize_program", "flappy_prize_period_results", "flappy_prize_winner_cases", "flappy_prize_winner_case_events"]) {
    assert.match(sql, new RegExp("alter table private\\." + table + " enable row level security"));
  }
  assert.match(sql, /s\.starts_at >= p\.activated_at/);
  const forwardSchedule = await read("supabase/migrations/20261225223149_unify_weekly_tournament_prize_schedule.sql");
  assert.match(forwardSchedule, /SELECT CASE p_rank WHEN 1 THEN 500 WHEN 2 THEN 300 WHEN 3 THEN 200 ELSE NULL END/);
  assert.match(forwardSchedule, /v_amount:=private\.weekly_tournament_prize_cents\(c\.effective_rank\)/);
  assert.match(sql, /c\.state<>'approved' then raise exception 'Candidate approval unavailable'/);
  assert.match(sql, /'paymentsEnabled',false/);
  assert.match(sql, /perform public\.rtw_admin_transition_winner/);
  assert.match(sql, /on conflict\(week,player_id\) do nothing/);
});

test("Flappy monetary admin endpoint is same-origin, owner-gated, and server-calculated", async () => {
  const route = await read("app/api/admin/flappy-race/prizes/route.ts");
  assert.match(route, /request\.headers\.get\("origin"\) !== new URL\(request\.url\)\.origin/);
  assert.match(route, /getAuthorizedPrizeAdmin\(\)/);
  assert.match(route, /flappy_decide_prize_candidate/);
  assert.match(route, /flappy_admin_allocate_prize/);
  assert.doesNotMatch(route, /amountCents\s*:/);
  assert.doesNotMatch(route, /rankPosition\s*:/);
  const contact = await read("app/api/prizes/winner-contact/route.ts");
  assert.match(contact, /rtw_weekly_prize_contacts/);
  assert.match(contact, /state\.paymentReady === true/);
  assert.match(contact, /weeklyPrizeCentsForRank/);
  assert.match(contact, /getWhatsAppClaimUrl\(profile\?\.username \?\? undefined, gameName, \{ week: c.week, rank: c.rankPosition \}\)/);
  assert.doesNotMatch(contact, /available_cents\s*<\s*2000/);
});

test("public Flappy status discloses activation but not automatic payment", async () => {
  const status = await read("components/game/flappy-tournament-status.tsx");
  assert.match(status, /prizeEffectiveAt/);
  assert.match(status, /payments never execute automatically/);
});
