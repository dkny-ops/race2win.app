import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(new URL("../supabase/migrations/20261123160257_auto_close_jumping_race_prize_period.sql", import.meta.url), "utf8");
const links = readFileSync(new URL("../components/game/other-game-admin-links.tsx", import.meta.url), "utf8");

test("Jumping automatic closure freezes only the immediately previous NY week and never enables payments", () => {
  assert.match(migration, /p_week is distinct from v_previous_week/i);
  assert.match(migration, /interval '11 minutes'/i);
  assert.match(migration, /jr_auto_close_previous_week/i);
  assert.match(migration, /'30 5 \* \* \*'/);
  assert.match(migration, /paymentsEnabled', false/i);
  assert.doesNotMatch(migration, /rtw_owner_confirm_full_balance_paid|prize_balances|payouts/i);
});

test("cross-game winner links stay inside owner-only administrative routes and preserve player and week", () => {
  assert.match(links, /const auth=await getAuthorizedPrizeAdmin\(\);if\(!auth\)return null/);
  assert.match(links, /slug==="race-to-win"\?"\/admin\/prize-review":"\/admin\/prize-review\/"\+slug/);
  assert.match(links, /filter\(g=>g.slug!==currentGame\)/);
  assert.match(links, /"\?week="\+encodeURIComponent\(period\)\+"#winner-"\+encodeURIComponent\(playerId\)/);
  assert.match(links, /\.eq\("player_id",playerId\)/);
  assert.match(links, /\.eq\("tournament_week_start",period\)/);
  assert.doesNotMatch(links, /NEXT_PUBLIC_|service_role|\/players\?q=/i);
  const overview=readFileSync(new URL("../components/game/weekly-admin-overview.tsx",import.meta.url),"utf8");
  assert.match(overview,/id=\{t\?\.player_id\?"winner-"\+t.player_id:undefined\}/);
  for(const page of ["page.tsx","flappy-race/page.tsx","jumping-race/page.tsx"]){
    const source=readFileSync(new URL("../app/admin/prize-review/"+page,import.meta.url),"utf8");
    assert.match(source,/getAuthorizedPrizeAdmin/);
    assert.match(source,/requestedWeek=\{typeof selectedWeek==="string"\?selectedWeek:undefined\}/);
  }
});
