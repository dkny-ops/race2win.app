// Run with PGLITE_MODULE pointing at an isolated PostgreSQL/PGlite installation.
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
const run=sql=>db.exec(sql);
const one=async(sql)=>(await db.query(sql)).rows[0];
const owner='11111111-1111-4111-8111-111111111111', player='22222222-2222-4222-8222-222222222222';
const games=['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','cccccccc-cccc-4ccc-8ccc-cccccccccccc'];
const aw=['10111111-1111-4111-8111-111111111111','20111111-1111-4111-8111-111111111111','30111111-1111-4111-8111-111111111111','40111111-1111-4111-8111-111111111111'];
const credits=['50111111-1111-4111-8111-111111111111','60111111-1111-4111-8111-111111111111','70111111-1111-4111-8111-111111111111'];
try {
await run(readFileSync(new URL('./fixtures/weekly-prize-identity-baseline.sql',import.meta.url),'utf8'));
await run(readFileSync(new URL('./fixtures/prelaunch-prize-reset-baseline.sql',import.meta.url),'utf8'));
await run(`
insert into private.admin_users values ('${owner}',true,true);
insert into public.games(id,slug) values ('${games[0]}','race-to-win'),('${games[1]}','flappy-race'),('${games[2]}','jumping-race');
insert into public.profiles values ('${player}','fixture-player');
insert into public.provisional_winners(id,game_id,player_id,tournament_week_start,award_type,rank_position,amount_cents,allocation_status,status)
values ('${aw[0]}','${games[0]}','${player}','2026-12-14','weekly_tournament',1,1500,'allocated','approved_for_payment'),
('${aw[1]}','${games[1]}','${player}','2026-12-14','weekly_tournament',1,500,'allocated','approved_for_payment'),
('${aw[2]}','${games[2]}','${player}','2026-12-14','weekly_tournament',2,300,'allocated','provisional'),
('${aw[3]}','${games[0]}','${player}','2026-12-07','weekly_tournament',1,1500,'allocated','approved_for_payment');
insert into public.prize_ledger_entries(id,player_id,game_id,provisional_winner_id,entry_type,amount_cents)
values ('${credits[0]}','${player}','${games[0]}','${aw[0]}','credit',1500),
('${credits[1]}','${player}','${games[1]}','${aw[1]}','credit',500),
('${credits[2]}','${player}','${games[0]}','${aw[3]}','credit',1500);
insert into public.payouts(id,player_id,amount_cents,status,paid_at) values ('81111111-1111-4111-8111-111111111111','${player}',1500,'paid','2026-12-15 15:00:00Z');
insert into public.payout_credit_allocations values ('81111111-1111-4111-8111-111111111111','${credits[2]}',1500,'settled',now());
insert into public.prize_ledger_entries(player_id,game_id,payout_id,entry_type,amount_cents)
values('${player}','${games[0]}','81111111-1111-4111-8111-111111111111','payout_settlement',-1500);
insert into private.flappy_prize_program(singleton,enabled,inaugural_week_start,activated_at) values(true,true,'2026-10-26','2026-10-26T05:00:00Z');
insert into private.jumping_race_prize_program(singleton,enabled,inaugural_week_start,activated_at) values(true,true,'2026-11-16','2026-11-16T05:00:00Z');
insert into private.flappy_prize_winner_cases(week,player_id,state) values('2026-12-14','${player}','approved');
insert into private.flappy_winner_cases(week,player_id,state) values('2026-12-14','${player}','pending_review');
insert into private.jumping_race_prize_winner_cases(week,player_id,state) values('2026-12-14','${player}','needs_additional_review');
insert into public.weekly_tournament_totals(game_id,player_id,tournament_week_start,rank_position,weekly_total_score,tie_break_status) values('${games[0]}','${player}','2026-12-14',1,100,'resolved');
insert into private.flappy_week_closures values('2026-12-14');
insert into private.flappy_prize_period_results values ('2026-12-14','${player}','fixture-player',100,array[100],1,false);
insert into private.jumping_race_prize_period_results values ('2026-12-14','${player}','fixture-player',100,array[100],1,false);
`);
await run(readFileSync(new URL('../../supabase/migrations/20261225225040_weekly_prize_identity.sql',import.meta.url),'utf8'));
assert.equal(Number((await one('select available_cents n from public.prize_balances')).n),2000);
await run('begin;'+readFileSync(new URL('../../supabase/migrations/20261226000302_archive_prelaunch_test_prizes_and_enforce_launch_boundary.sql',import.meta.url),'utf8')+';commit;');
assert.equal(Number((await one('select available_cents n from public.prize_balances')).n),0);
assert.equal(Number((await one("select count(*) n from public.prize_ledger_entries where entry_type='credit_reversal'")).n),2);
assert.equal(Number((await one("select count(*) n from public.prize_ledger_entries where entry_type='credit'")).n),3);
assert.equal(Number((await one("select count(*) n from public.payouts where status='paid' and amount_cents=1500")).n),1);
assert.equal((await one("select status from public.provisional_winners where id='"+aw[3]+"'")).status,'paid');
assert.equal((await one("select status from public.provisional_winners where id='"+aw[2]+"'")).status,'expired');
assert.equal(Number((await one("select count(*) n from public.provisional_winners where status in ('provisional','claim_started','under_review','verified','approved_for_payment')")).n),0);
assert.equal((await one("select state from private.jumping_race_prize_winner_cases")).state,'rejected');
assert.equal((await one("select state from private.flappy_winner_cases")).state,'rejected');
assert.equal((await one("select count(*) n from private.rtw_effective_winner_candidates('2026-12-14')")).n,0);
assert.equal((await one("select count(*) n from private.flappy_prize_effective_candidates('2026-12-14')")).n,0);
assert.equal((await one("select count(*) n from private.jr_prize_effective_candidates('2026-12-14')")).n,0);
assert.deepEqual((await one("select public.rtw_weekly_prize_contacts('"+player+"') as x")).x.claims,[]);
await assert.rejects(run("insert into public.provisional_winners(game_id,player_id,tournament_week_start,award_type,rank_position,amount_cents,allocation_status,status) values ('"+games[0]+"','"+player+"','2026-12-14','weekly_tournament',1,500,'allocated','provisional')"),/Pre-launch test prizes/);
await assert.rejects(run("update public.prize_ledger_entries set amount_cents=999"),/append-only/);
const s=['11111111-aaaa-4111-8111-111111111111','22222222-aaaa-4111-8111-111111111111','33333333-aaaa-4111-8111-111111111111'];
const starts=['2026-12-31T23:00:00-05:00','2026-12-31T23:59:59-05:00','2027-01-01T00:00:00-05:00'];
const end=['2026-12-31T23:00:10-05:00','2027-01-01T00:00:01-05:00','2027-01-01T00:00:10-05:00'];
const pts=[900,700,100];
for(let i=0;i<3;i++){
  const day=i===0?'2026-12-31':'2027-01-01';
  await run(`insert into public.game_sessions values('${s[i]}','${player}','${games[0]}','${starts[i]}');
  insert into public.validated_runs values(gen_random_uuid(),'${s[i]}','${games[0]}','${player}','${day}','2026-12-28',${pts[i]},'${end[i]}','valid');
  insert into private.flappy_sessions values('${s[i]}','${starts[i]}');
  insert into private.flappy_runs values('${player}','${day}',${pts[i]},'${s[i]}','${games[1]}','2026-12-28','valid');
  insert into private.jumping_race_sessions values('${s[i]}','${player}','${starts[i]}');
  insert into private.jumping_race_results values('${player}',${pts[i]},'${end[i]}','${s[i]}','verified');`);
}
await run("select private.refresh_competition_week('"+games[0]+"','2026-12-28')");
assert.equal(Number((await one("select weekly_total_score n from public.weekly_tournament_totals where tournament_week_start='2026-12-28'")).n),100);
assert.equal(Number((await one("select weekly_total n from private.flappy_prize_standings('2026-12-28')")).n),100);
assert.equal(Number((await one("select weekly_total n from private.jr_prize_standings('2026-12-28')")).n),100);

// Postponement: prior migration retains its historical Jan 1 test above.
// New schedule must exclude Jan 1-3 and sessions that straddle midnight.
await run('begin;'+readFileSync(new URL('../../supabase/migrations/20261226011528_move_official_tournament_start_to_january_4.sql',import.meta.url),'utf8')+';commit;');
assert.equal((await one("select private.weekly_prize_first_week()::text d")).d,'2027-01-04');
assert.equal((await one("select private.weekly_prize_launch_at() = '2027-01-04T05:00:00Z'::timestamptz ok")).ok,true);
for (const table of ['flappy_prize_program','jumping_race_prize_program']) {
  const row=await one("select enabled and inaugural_week_start='2027-01-04' and activated_at='2027-01-04T05:00:00Z'::timestamptz ok from private."+table);
  assert.equal(row.ok,true);
}
const afterShift=[
 ['44444444-aaaa-4111-8111-111111111111','2027-01-03T23:00:00-05:00','2027-01-03T23:00:10-05:00','2027-01-03','2026-12-28',900],
 ['55555555-aaaa-4111-8111-111111111111','2027-01-03T23:59:59-05:00','2027-01-04T00:00:01-05:00','2027-01-04','2027-01-04',700],
 ['66666666-aaaa-4111-8111-111111111111','2027-01-04T00:00:00-05:00','2027-01-04T00:00:10-05:00','2027-01-04','2027-01-04',200],
];
for(const [session,started,finished,day,week,score] of afterShift){
 await run(`insert into public.game_sessions values('${session}','${player}','${games[0]}','${started}');
  insert into public.validated_runs values(gen_random_uuid(),'${session}','${games[0]}','${player}','${day}','${week}',${score},'${finished}','valid');
  insert into private.flappy_sessions values('${session}','${started}');
  insert into private.flappy_runs values('${player}','${day}',${score},'${session}','${games[1]}','${week}','valid');
  insert into private.jumping_race_sessions values('${session}','${player}','${started}');
  insert into private.jumping_race_results values('${player}',${score},'${finished}','${session}','verified');`);
}
await run("select private.refresh_competition_week('"+games[0]+"','2027-01-04')");
assert.equal(Number((await one("select weekly_total_score n from public.weekly_tournament_totals where tournament_week_start='2027-01-04'")).n),200);
assert.equal(Number((await one("select weekly_total n from private.flappy_prize_standings('2027-01-04')")).n),200);
assert.equal(Number((await one("select weekly_total n from private.jr_prize_standings('2027-01-04')")).n),200);
assert.equal(Number((await one("select count(*) n from private.rtw_effective_winner_candidates('2026-12-28')")).n),0);
assert.equal(Number((await one("select count(*) n from private.flappy_prize_standings('2026-12-28')")).n),0);
assert.equal(Number((await one("select count(*) n from private.jr_prize_standings('2026-12-28')")).n),0);
assert.equal(Number((await one('select available_cents n from public.prize_balances')).n),0);
for(const role of ['anon','authenticated','service_role']){
 assert.equal((await one("select has_function_privilege('"+role+"','private.weekly_prize_launch_at()','EXECUTE') ok")).ok,false);
}
console.log('PASS: Jan 4 midnight New York across all 3 games, Jan 1-3 practice excluded, spanning run excluded, old balances and privilege restrictions preserved');

await run(readFileSync(new URL('../../supabase/migrations/20261226001155_read_only_official_previous_week_winners.sql',import.meta.url),'utf8'));
for(const slug of ['race-to-win','flappy-race','jumping-race']) assert.deepEqual((await one("select public.rtw_read_official_last_week_winners('"+slug+"','2026-12-14') x")).x,[]);
await run('set role anon');
await assert.rejects(run("select public.rtw_read_official_last_week_winners('race-to-win','2026-12-14')"),/permission denied/);
await run('reset role');
// Isolated simulated post-launch week: override only the cutoff helper and
// seed a new official snapshot in the previous completed week, never prod.
const last=(await one("select (date_trunc('week',now() AT TIME ZONE 'America/New_York')::date-7)::text d")).d;
const official='91919191-9191-4191-8191-919191919191';
await run("create or replace function private.weekly_prize_launch_at() returns timestamptz language sql immutable set search_path to '' as $$ select '2020-01-01T05:00:00Z'::timestamptz $$");
await run(`delete from public.weekly_tournament_totals where tournament_week_start='${last}';
 delete from private.flappy_prize_period_results where week='${last}';
 delete from private.jumping_race_prize_period_results where week='${last}';
 delete from private.flappy_week_closures where week='${last}';
 insert into public.profiles values ('${official}','official-fixture');
 update private.flappy_prize_program set inaugural_week_start='2020-01-06';
 update private.jumping_race_prize_program set inaugural_week_start='2020-01-06';
 insert into public.weekly_tournament_totals(game_id,player_id,tournament_week_start,rank_position,weekly_total_score,tie_break_status) values ('${games[0]}','${official}','${last}',1,321,'resolved');
 insert into private.flappy_prize_period_results values ('${last}','${official}','official-fixture',321,array[321],1,false);
 insert into private.jumping_race_prize_period_results values ('${last}','${official}','official-fixture',321,array[321],1,false);
 insert into private.flappy_week_closures values ('${last}');`);
for(const slug of ['race-to-win','flappy-race','jumping-race']){
 const list=(await one("select public.rtw_read_official_last_week_winners('"+slug+"','"+last+"') x")).x;
 assert.ok(list.some(c=>c.username==='official-fixture'&&c.rank===1&&c.weeklyTotal===321&&c.amountCents===500),slug);
}
console.log('PASS: immutable credit reversals, old settled payout preserved, no pending claims, no old award recreation, launch cutoff for all three games, spanning-activation sessions excluded');
} catch(e){console.error(e.message,e.code,e.detail,e.where);process.exitCode=1;} finally {await db.close();}
