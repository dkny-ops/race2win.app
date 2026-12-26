// Native PostgreSQL 17 benchmark using only generated rows on loopback.
// Set POSTGRES_BIN_DIR to the directory containing PostgreSQL 17 initdb/pg_ctl
// and PG_MODULE to a temporary node-postgres installation. No remote database.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
const {default:pgModule}=await import(process.env.PG_MODULE||'pg');
const {Client}=pgModule;
const root=mkdtempSync(join(tmpdir(),'rtw-rank-pg-'));
const dataDir=join(root,'db'), port=55439;
const bin=process.env.POSTGRES_BIN_DIR;
if(!bin)throw Error('POSTGRES_BIN_DIR must point to an installed PostgreSQL 17 binary directory');
function command(name,args){
 const r=spawnSync(join(bin,name),args,{stdio:'pipe',encoding:'utf8'});
 if(r.status!==0)throw Error(name+': '+r.stderr+' '+r.stdout);
}
function start(){
 command('initdb',['-D',dataDir,'-A','trust','-U','rank_test','--no-locale','--encoding=UTF8']);
 command('pg_ctl',['-D',dataDir,'-l',join(root,'postgres.log'),'-o','-h 127.0.0.1 -p '+port+' -c unix_socket_directories=\'\'','-w','start']);
}
function stop(){try{command('pg_ctl',['-D',dataDir,'-m','fast','-w','stop']);}catch{}}
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const migration=process.env.RANK_MIGRATION_PATH?readFileSync(process.env.RANK_MIGRATION_PATH,'utf8'):read('../../supabase/migrations/20261226005256_incremental_rtw_weekly_ranking_refresh.sql','utf8');
const mainGame='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',otherGame='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const week='2027-01-04',scenarioWeek='2027-01-11';
const clients=[];
async function connect(db){const c=new Client({host:'127.0.0.1',port,database:db,user:'rank_test',connectionTimeoutMillis:5000,query_timeout:45000});await c.connect();await c.query("set statement_timeout='40s'");clients.push(c);return c;}
async function one(c,q,params=[]){return (await c.query(q,params)).rows[0];}
async function snapshot(c){
 const [daily,weekly,states,flags,reviews,verifications,awards,ledger,balances]=await Promise.all([
 c.query("select game_id,player_id,tournament_day::text,tournament_week_start::text,daily_rank,validated_run_id,score from public.daily_top_scores order by game_id,tournament_week_start,tournament_day,player_id,daily_rank"),
 c.query("select game_id,player_id,tournament_week_start::text,weekly_total_score,individual_scores,rank_position,tie_break_status from public.weekly_tournament_totals order by game_id,tournament_week_start,rank_position,player_id"),
 c.query("select game_id,tournament_week_start::text,leader_player_id from private.weekly_leadership_state order by game_id,tournament_week_start"),
 c.query("select player_id,game_id,subject_type,subject_id,status,severity,signal_summary,signal_data from public.fraud_flags order by subject_id,subject_type"),
 c.query("select subject_type,subject_id,status,decision_note from public.fraud_reviews order by subject_id,subject_type"),
 c.query("select validated_run_id,game_session_id,player_id,game_id,tournament_week_start::text,reason,status from private.weekly_leader_human_verifications order by validated_run_id"),
 c.query("select id,game_id,player_id,status,rank_position,amount_cents,admin_note from public.provisional_winners order by id"),
 c.query("select player_id,game_id,provisional_winner_id,entry_type,amount_cents,reason from public.prize_ledger_entries order by provisional_winner_id,entry_type"),
 c.query("select player_id,available_cents from public.prize_balances order by player_id")
 ]);
 return [daily.rows,weekly.rows,states.rows,flags.rows,reviews.rows,verifications.rows,awards.rows,ledger.rows,balances.rows];
}
async function compare(legacy,opt,label){
 const [a,b]=await Promise.all([snapshot(legacy),snapshot(opt)]);
 for(let i=0;i<a.length;i++)assert.deepEqual(b[i],a[i],label+' snapshot '+i);
 const first=await one(opt,"select count(*) n from public.weekly_tournament_totals t where t.game_id=$1 and t.tournament_week_start=$2",[mainGame,week]);assert.ok(Number(first.n)>=2000);
}
const createRun=`with s as (
 insert into public.game_sessions(id,user_id,game_id,started_at,gameplay_version)
 values(md5($1::text||':s')::uuid,md5('player:'||$2::text)::uuid,$3::uuid,$4::timestamptz,$7::text) returning *
)
insert into public.validated_runs(id,game_session_id,game_id,player_id,tournament_day,tournament_week_start,score,completed_at,eligibility_status)
select md5($1::text||':r')::uuid,id,game_id,user_id,($5::timestamptz AT TIME ZONE 'America/New_York')::date,private.week_start_for_date(($5::timestamptz AT TIME ZONE 'America/New_York')::date),$6,$5,$8 from s`;
const add=(c,id,player,score,started='2027-01-16T17:00:00Z',completed='2027-01-16T17:00:10Z',version='rtw-v6',status='valid',game=mainGame)=>c.query(createRun,[id,player,game,started,completed,score,version,status]);
const seed=`
insert into public.games(id,slug) values('${mainGame}','race-to-win'),('${otherGame}','flappy-race');
insert into auth.users(id) select md5('player:'||p::text)::uuid from generate_series(1,2100) p;
insert into public.game_sessions(id,user_id,game_id,started_at)
select md5('seed:'||p||':'||i||':s')::uuid,md5('player:'||p)::uuid,'${mainGame}'::uuid,
 '2027-01-04T12:00:00Z'::timestamptz+((i-1)%7)*interval '1 day'+i*interval '1 second'
from generate_series(1,2000) p cross join generate_series(1,10) i;
insert into public.validated_runs(id,game_session_id,game_id,player_id,tournament_day,tournament_week_start,score,completed_at,eligibility_status)
select md5('seed:'||p||':'||i||':r')::uuid,s.id,s.game_id,s.user_id,(s.started_at AT TIME ZONE 'America/New_York')::date,'2027-01-04',
 case when p in (1,2) then 5000+i else ((p*13+i*29)%997)+i end,s.started_at+interval '10 seconds','valid'
from generate_series(1,2000) p cross join generate_series(1,10) i join public.game_sessions s on s.id=md5('seed:'||p||':'||i||':s')::uuid;
select private.refresh_competition_week('${mainGame}','2027-01-04');
select private.refresh_weekly_leadership_state('${mainGame}','2027-01-04');
create trigger validated_runs_protect_update before update on public.validated_runs for each row execute function private.protect_validated_run_update();
create trigger validated_runs_refresh_competition after insert or delete or update of eligibility_status on public.validated_runs for each row execute function private.after_validated_run_change();
create trigger validated_runs_require_weekly_leader_human_verification after insert on public.validated_runs for each row execute function private.require_weekly_leader_human_verification();
create trigger validated_runs_z_record_weekly_leadership_state after insert or delete or update of eligibility_status on public.validated_runs for each row execute function private.record_weekly_leadership_state();
`;
async function raceLoad(db,count=96,workers=8){
 console.log('Starting concurrent test:',db,count,workers);
 const cs=await Promise.all(Array.from({length:workers},()=>connect(db)));
 console.log('Connected benchmark clients:',db,cs.length);
 const before=performance.now();
 const timings=[];
 try {
 await Promise.all(cs.map(async(c,j)=>{for(let i=j;i<count;i+=workers){const started=performance.now();await add(c,'load'+i,i<32?3:4+(i*17)%1800,1000+i,'2027-01-09T17:00:00Z','2027-01-09T17:00:10Z');timings.push(performance.now()-started);if(timings.length%6===0)console.log('Completed',db,timings.length);}}));
 }finally{await Promise.all(cs.map(c=>c.end()));for(const c of cs)clients.splice(clients.indexOf(c),1);}
 timings.sort((a,b)=>a-b);
 return {count,workers,ms:Math.round(performance.now()-before),p95:Math.round(timings[Math.ceil(timings.length*.95)-1])};
}
let admin,legacy,opt;
try {
 start();
 admin=await connect('postgres');
 console.log((await one(admin,'select version() v')).v);
 await admin.query('create role anon; create role authenticated; create role service_role');
 await admin.query('create database legacy');
} catch(e) {
 console.error(e?.message??e);stop();rmSync(root,{recursive:true,force:true});throw e;
}
try {
 legacy=await connect('legacy');
 await legacy.query(read('./fixtures/weekly-prize-identity-baseline.sql').replace('create role anon; create role authenticated; create role service_role;',''));
 await legacy.query(read('./fixtures/prelaunch-prize-reset-baseline.sql'));
 await legacy.query(read('./fixtures/rank-incremental-baseline.sql'));
 await legacy.query(seed);
 assert.equal(Number((await one(legacy,"select count(*) n from public.validated_runs")).n),20000);
 assert.equal(Number((await one(legacy,"select count(*) n from public.weekly_tournament_totals where tie_break_status='exact_tie' and rank_position<=2")).n),2);
 await legacy.end();clients.splice(clients.indexOf(legacy),1);legacy=null;
 await admin.query('create database optimized template legacy');
 legacy=await connect('legacy');opt=await connect('optimized');
 await opt.query('begin;'+migration+';commit;');
 await compare(legacy,opt,'before/after migration');
 console.log('PASS: no existing score or rank changed on migration, 2,000 players and 20,000 runs');
 // Verify least privilege and unchanged score authorship.
 await opt.query('set role anon');
 await assert.rejects(opt.query("select private.refresh_rtw_competition_player_day('"+mainGame+"',gen_random_uuid(),'2027-01-04','2027-01-04')"),/permission denied/);
 await assert.rejects(opt.query("insert into public.validated_runs(id) values(gen_random_uuid())"),/permission denied/);
 await opt.query('reset role');
 await opt.query('set role authenticated');
 await assert.rejects(opt.query("select private.refresh_rtw_competition_player_day('"+mainGame+"',gen_random_uuid(),'2027-01-04','2027-01-04')"),/permission denied/);
 await opt.query('reset role');
 const unchangedId=(await one(opt,"select id from public.daily_top_scores where player_id=md5('player:2000')::uuid limit 1")).id;
 // First benchmark the optimized path under concurrent writes. The old
 // hot path timed out in the 20k-row run (six competing finalizations),
 // so compare ALL persisted results with its canonical full rebuild on
 // the identical final input set, rather than repeatedly blocking.
 const b=await raceLoad('optimized',96,8);
 console.log(JSON.stringify({incremental:b}));
 assert.ok(b.p95<5000,'local concurrent percentile must be under five seconds');
 // Legacy is a disposable test database; insert the same already-validated
 // rows, then run the unchanged full reference materialization once.
 await legacy.query("ALTER TABLE public.validated_runs DISABLE TRIGGER USER");
 for(let i=0;i<96;i++)await add(legacy,'load'+i,i<32?3:4+(i*17)%1800,1000+i,'2027-01-09T17:00:00Z','2027-01-09T17:00:10Z');
 await legacy.query("ALTER TABLE public.validated_runs ENABLE TRIGGER USER");
 // Clear ONLY synthetic derived materialization before reference rebuild.
 await legacy.query("delete from public.daily_top_scores where game_id=$1 and tournament_week_start=$2",[mainGame,week]);
 await legacy.query("delete from public.weekly_tournament_totals where game_id=$1 and tournament_week_start=$2",[mainGame,week]);
 await legacy.query("select private.refresh_competition_week($1,$2)",[mainGame,week]);
 await legacy.query("select private.refresh_weekly_leadership_state($1,$2)",[mainGame,week]);
 await compare(legacy,opt,'concurrent finalizations');
 assert.equal((await one(opt,"select count(*) n from public.daily_top_scores where id=$1",[unchangedId])).n,'1');
 console.log('PASS: concurrent finalizations exact, untouched player/day unchanged');
 // Each scenario is run against both old and new triggers with identical user/run IDs.
 for(const c of [legacy,opt]){
  await add(c,'prelaunch',2001,999999,'2026-12-31T23:59:59-05:00','2027-01-01T00:00:05-05:00');
  await add(c,'launch',2001,42,'2027-01-01T00:00:00-05:00','2027-01-01T00:00:10-05:00');
  for(let i=0;i<10;i++)await add(c,'top7'+i,2002,i*10,'2027-01-12T12:00:00Z','2027-01-12T12:00:10Z');
  // Repeats / invalid scores are handled by existing unique and eligibility guards.
  await assert.rejects(add(c,'top70',2002,1),/duplicate key/);
  await add(c,'review',2003,99999,'2027-01-12T12:00:00Z','2027-01-12T12:00:10Z','rtw-v6','under_review');
  await c.query("update public.validated_runs set eligibility_status='valid' where id=md5('review:r')::uuid");
  await c.query("update public.validated_runs set eligibility_status='disqualified' where id=md5('review:r')::uuid");
  // DELETE an unranked run, no foreign-key workaround or score changes.
  await c.query("delete from public.validated_runs where id=md5('review:r')::uuid");
  await add(c,'otherGame',2004,77,'2027-01-12T12:00:00Z','2027-01-12T12:00:10Z','rtw-v6','valid',otherGame);
  // Verify a new v7 leader remains held by the same step-up trigger.
  await add(c,'human',2005,1000000,'2027-01-12T12:00:00Z','2027-01-12T12:00:10Z','rtw-v7');
  assert.equal((await one(c,"select eligibility_status from public.validated_runs where id=md5('human:r')::uuid")).eligibility_status,'under_review');
  assert.equal((await one(c,"select reason from private.weekly_leader_human_verifications where validated_run_id=md5('human:r')::uuid")).reason,'weekly_leadership');
  await assert.rejects(c.query("update public.validated_runs set eligibility_status='valid' where id=md5('human:r')::uuid"),/Pending human verification/);
  await c.query("begin; select set_config('app.rtw_weekly_leader_human_verification','on',true); update private.weekly_leader_human_verifications set status='verified',verified_at=now() where validated_run_id=md5('human:r')::uuid; update public.validated_runs set eligibility_status='valid' where id=md5('human:r')::uuid; commit;");
  // Existing prize reconciliation remains identical, including reversing an unpaid approved synthetic credit.
  await c.query(`insert into public.provisional_winners(id,game_id,player_id,tournament_week_start,award_type,rank_position,amount_cents,allocation_status,status)
    values(md5('testaward')::uuid,'${mainGame}',md5('player:2005')::uuid,'${scenarioWeek}','weekly_tournament',1,500,'allocated','approved_for_payment');
    insert into public.prize_ledger_entries(id,player_id,game_id,provisional_winner_id,entry_type,amount_cents)
    values(md5('testcredit')::uuid,md5('player:2005')::uuid,'${mainGame}',md5('testaward')::uuid,'credit',500);`);
  await add(c,'otherleader',2006,2000000);
  assert.equal((await one(c,"select status from public.provisional_winners where id=md5('testaward')::uuid")).status,'disqualified');
  assert.equal((await one(c,"select available_cents from public.prize_balances where player_id=md5('player:2005')::uuid")).available_cents,'0');
  assert.equal((await one(c,"select weekly_total_score from public.weekly_tournament_totals where player_id=md5('player:2001')::uuid and tournament_week_start='2026-12-28'")).weekly_total_score,'42');
  assert.equal((await one(c,"select count(*) n from public.daily_top_scores where player_id=md5('player:2002')::uuid and tournament_day='2027-01-12'")).n,'7');
  assert.equal((await one(c,"select weekly_total_score from public.weekly_tournament_totals where player_id=md5('player:2002')::uuid and tournament_week_start='2027-01-11'")).weekly_total_score,'420');
  // NY Sunday/Monday and daylight-saving boundary assigned by identical server helpers.
  await add(c,'dstSun',2007,10,'2027-03-14T23:59:50-04:00','2027-03-14T23:59:59-04:00');
  await add(c,'dstMon',2007,20,'2027-03-15T00:00:00-04:00','2027-03-15T00:00:01-04:00');
  assert.equal((await one(c,"select count(*) n from public.weekly_tournament_totals where player_id=md5('player:2007')::uuid")).n,'2');
 }
 await compare(legacy,opt,'cutoff, review, duplicate, top-7, human verification, awards, game and DST boundaries');
 console.log('PASS: exact launch cutoff, top seven and full vector, ties, anti-fraud review, duplicate denial, leadership step-up, ledger reversal and game/week isolation.');
 // Compare actual official selection on a synthetic past closed week.
 for(const c of [legacy,opt]){
  await c.query("create or replace function private.weekly_prize_launch_at() returns timestamptz language sql immutable set search_path to '' as $$ select '2026-01-01T05:00:00Z'::timestamptz $$");
  await add(c,'closed1',2008,121,'2026-12-14T12:00:00Z','2026-12-14T12:01:00Z');
  await add(c,'closed2',2009,120,'2026-12-14T12:00:00Z','2026-12-14T12:01:00Z');
  await add(c,'closed3',2010,119,'2026-12-14T12:00:00Z','2026-12-14T12:01:00Z');
 }
 const winners=c=>c.query("select player_id,rank_position,weekly_total_score,tie_break_status from private.rtw_effective_winner_candidates('2026-12-14') order by rank_position");
 const [x,y]=await Promise.all([winners(legacy),winners(opt)]);assert.equal(y.rows.length,3);assert.deepEqual(y.rows,x.rows);
 await compare(legacy,opt,'closed week winners');
 console.log('PASS: closed-week official winners identical. No production data used.');
} catch(e){console.error(e.message,e.code,e.detail,e.where);process.exitCode=1;}
finally{await Promise.all(clients.map(c=>c.end().catch(()=>{})));stop();rmSync(root,{recursive:true,force:true});}
