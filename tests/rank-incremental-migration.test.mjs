import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const migration=readFileSync(new URL('../supabase/migrations/20261226005256_incremental_rtw_weekly_ranking_refresh.sql',import.meta.url),'utf8');
test('RTW incremental refresh is scoped to player and day and preserves same tie ordering, launch cutoff and lock',()=>{
 assert.match(migration,/DELETE FROM public\.daily_top_scores\s+WHERE game_id=p_game_id AND player_id=p_player_id AND tournament_day=p_day/);
 assert.match(migration,/LIMIT 7/);
 assert.match(migration,/array_agg\(run.score ORDER BY run.score DESC,run.completed_at ASC,run.id ASC\)/);
 assert.match(migration,/ORDER BY total.weekly_total_score DESC,total.individual_scores DESC,total.player_id ASC/);
 assert.match(migration,/PARTITION BY total.weekly_total_score,total.individual_scores/);
 assert.match(migration,/private\.weekly_prize_launch_at\(\)/);
 assert.match(migration,/rtw:competition:week:/);
 assert.match(migration,/private\.reconcile_stale_competition_winners/);
});
test('existing fraud trigger and non-RTW rebuild retained; no new browser grants or ledger writes',()=>{
 assert.match(migration,/insert into public\.fraud_flags/);
 assert.match(migration,/insert into public\.fraud_reviews/);
 assert.match(migration,/g.slug='race-to-win'/);
 assert.match(migration,/else\s+perform private\.refresh_competition_week/);
 assert.match(migration,/REVOKE ALL ON FUNCTION private\.refresh_rtw_competition_player_day\(uuid,uuid,date,date\) FROM PUBLIC,anon,authenticated,service_role/);
 assert.doesNotMatch(migration,/(?:INSERT INTO|UPDATE|DELETE FROM) public\.(?:validated_runs|prize_balances|prize_ledger_entries|provisional_winners|payouts)\b/i);
 assert.doesNotMatch(migration,/disable trigger|disable row level security|create (?:or replace )?function public\./i);
});
