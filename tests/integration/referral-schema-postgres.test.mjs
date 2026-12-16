// Native PostgreSQL, isolated local synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const bin = process.env.PSQL_BIN || 'psql';
if (process.env.PGHOST && process.env.PGHOST !== '127.0.0.1') throw Error('Local PostgreSQL only');
if (process.env.PGPORT && process.env.PGPORT !== '55439') throw Error('Local PostgreSQL only');
const env = {...process.env}; delete env.PGSERVICE; delete env.PGSERVICEFILE;
const name = `referral_schema_${process.pid}_${Date.now()}`;
const args = ['-X','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','55439','-U','postgres'];
const sql = (statement, db = name) => execFileSync(bin,[...args,'-d',db,'-c',statement],{env,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const file = path => execFileSync(bin,[...args,'-d',name,'-1','-f',fileURLToPath(new URL(path, import.meta.url))],{env,encoding:'utf8',stdio:['ignore','pipe','pipe']});
function install() {
 file('../../supabase/verification/local-auth-bootstrap.sql');
 sql(`create schema private;
  create table private.test_access_holds(player_id uuid primary key);
  create function public.rtw_is_game_access_held(uuid) returns boolean language sql as 'select exists(select 1 from private.test_access_holds where player_id=$1)';
  create table public.validated_runs(player_id uuid,eligibility_status text,referral_eligible boolean,completed_at timestamptz);
  create table private.flappy_runs(session_id uuid,player_id uuid,eligibility text,completed_at timestamptz);
  create table private.flappy_preflight_checks(session_id uuid,player_id uuid,verified_at timestamptz,consumed_at timestamptz);
  create table private.flappy_final_checks(session_id uuid,player_id uuid,verified_at timestamptz);
  create table private.jumping_race_results(session_id uuid,player_id uuid,result_status text,finalized_at timestamptz);
  create table private.jumping_race_sessions(id uuid,player_id uuid,verification_status text,final_verification_status text,verification_required boolean default true,verification_verified_at timestamptz)`);
 file('../../supabase/migrations/20261216124508_referral_game_chances.sql');
}
test('referral storage uses RLS, no browser access, and unique evidence', () => {
 sql(`create database ${name}`, 'postgres');
 try {
  install();
  // The two repeated New York hours at the DST boundary stay distinct in UTC.
  assert.equal(sql("select private.referral_utc_hour('2026-11-01 05:30+00') = '2026-11-01 05:00+00'::timestamptz"),'t');
  assert.equal(sql("select private.referral_utc_hour('2026-11-01 06:30+00') = '2026-11-01 06:00+00'::timestamptz"),'t');
  const tables = ['referral_game_codes','referral_game_attributions','referral_game_bonus_balances','referral_game_bonus_events'];
  for (const table of tables) {
   assert.equal(sql(`select relrowsecurity from pg_class where oid='private.${table}'::regclass`),'t');
   for (const role of ['anon','authenticated','service_role']) assert.equal(sql(`select has_table_privilege('${role}','private.${table}','SELECT,INSERT,UPDATE,DELETE')`),'f');
  }
  sql("insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222')");
  const code=sql("insert into private.referral_game_codes(inviter_id,game_slug,code_hash) values ('11111111-1111-4111-8111-111111111111','flappy-race',decode(repeat('ab',32),'hex')) returning id");
  sql(`insert into private.referral_game_attributions(invitee_id,code_id) values ('22222222-2222-4222-8222-222222222222','${code}')`);
  assert.throws(()=>sql(`insert into private.referral_game_attributions(invitee_id,code_id) values ('22222222-2222-4222-8222-222222222222','${code}')`));
  assert.throws(()=>sql("insert into private.referral_game_bonus_balances(player_id,game_slug,balance) values ('11111111-1111-4111-8111-111111111111','flappy-race',-1)"));
 } finally { sql(`drop database ${name} with (force)`, 'postgres'); }
});

test('parallel attempts cannot duplicate a referral reward', async () => {
 const { promisify } = await import('node:util');
 const { execFile } = await import('node:child_process');
 const run = promisify(execFile);
 sql(`create database ${name}`, 'postgres');
 try {
  install();
  sql("insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222')");
  const insert = "insert into private.referral_game_bonus_events(player_id,game_slug,invitee_id,event_type,amount) values ('11111111-1111-4111-8111-111111111111','flappy-race','22222222-2222-4222-8222-222222222222','earned',2)";
  const outcomes = await Promise.allSettled(Array.from({length: 6}, () => run(bin,[...args,'-d',name,'-c',insert],{env})));
  assert.equal(outcomes.filter(outcome => outcome.status === 'fulfilled').length, 1);
  assert.equal(sql("select count(*) from private.referral_game_bonus_events"),'1');
 } finally { sql(`drop database ${name} with (force)`, 'postgres'); }
});

test('qualified referral awards are serialized, capped and idempotent on real PostgreSQL', async () => {
 const { promisify } = await import('node:util');
 const { execFile } = await import('node:child_process');
 const run = promisify(execFile);
 sql(`create database ${name}`, 'postgres');
 try {
  install();
  const inviter='11111111-1111-4111-8111-111111111111';
  const invitees=Array.from({length:6},(_,i)=>`22222222-2222-4222-8222-${String(i+1).padStart(12,'0')}`);
  sql(`insert into auth.users(id,email_confirmed_at) values ${[inviter,...invitees].map(id=>`('${id}',now())`).join(',')}`);
  const code=sql(`insert into private.referral_game_codes(inviter_id,game_slug,code_hash) values ('${inviter}','jumping-race',decode(repeat('ab',32),'hex')) returning id`);
  sql(`insert into private.referral_game_attributions(invitee_id,code_id) values ${invitees.map(id=>`('${id}','${code}')`).join(',')}`);
  assert.equal(sql(`select private.referral_game_award('${invitees[0]}')`),'pending');
  assert.equal(sql(`select count(*) from private.referral_game_bonus_events`),'0');
  sql(`insert into public.validated_runs(player_id,eligibility_status,referral_eligible,completed_at) values ${invitees.map(id=>`('${id}','under_review',false,clock_timestamp())`).join(',')}`);
  // Concurrent verification updates invoke the same triggers as application writes.
  await Promise.all(invitees.map(id=>run(bin,[...args,'-d',name,'-c',`update public.validated_runs set eligibility_status='valid' where player_id='${id}'`],{env,encoding:'utf8'})));
  assert.equal(sql(`select count(*) from private.referral_game_bonus_events where event_type='earned'`),'5');
  assert.equal(sql(`select count(*) from private.referral_game_attributions where status='hourly_limit'`),'1');
  const calls=await Promise.all(invitees.map(id=>run(bin,[...args,'-d',name,'-c',`select private.referral_game_award('${id}')`],{env,encoding:'utf8'})));
  assert.equal(calls.filter(r=>r.stdout.trim()==='rewarded').length,5);
  assert.equal(calls.filter(r=>r.stdout.trim()==='hourly_limit').length,1);
  assert.equal(sql(`select balance from private.referral_game_bonus_balances where player_id='${inviter}' and game_slug='jumping-race'`),'10');
  assert.equal(sql(`select count(*) from private.referral_game_bonus_events where event_type='earned'`),'5');
  const first=invitees.find((_,i)=>calls[i].stdout.trim()==='rewarded');
  assert.equal(sql(`select private.referral_game_award('${first}')`),'rewarded');
  assert.equal(sql(`select balance from private.referral_game_bonus_balances where player_id='${inviter}'`),'10');
  for(const role of ['anon','authenticated','service_role']) assert.equal(sql(`select has_function_privilege('${role}','private.referral_game_award(uuid)','EXECUTE')`),'f');
 } finally { sql(`drop database ${name} with (force)`, 'postgres'); }
});

test('bonus consumption serializes parallel sessions and rolls back with its transaction', async () => {
 const { promisify }=await import('node:util'); const { execFile }=await import('node:child_process');
 const { randomUUID }=await import('node:crypto'); const run=promisify(execFile);
 sql(`create database ${name}`,'postgres');
 try {
  install();
  const player='11111111-1111-4111-8111-111111111111';
  sql(`insert into auth.users(id) values ('${player}'); insert into private.referral_game_bonus_balances values ('${player}','flappy-race',2)`);
  const rollbackId=randomUUID();
  sql(`begin; select private.referral_game_consume('${player}','flappy-race','${rollbackId}'); rollback`);
  assert.equal(sql(`select balance from private.referral_game_bonus_balances where player_id='${player}'`),'2');
  const sessions=Array.from({length:5},()=>randomUUID());
  const calls=await Promise.all(sessions.map(id=>run(bin,[...args,'-d',name,'-c',`select private.referral_game_consume('${player}','flappy-race','${id}')`],{env,encoding:'utf8'})));
  assert.equal(calls.filter(r=>r.stdout.trim()==='t').length,2);
  assert.equal(calls.filter(r=>r.stdout.trim()==='f').length,3);
  const used=sessions.find((_,i)=>calls[i].stdout.trim()==='t');
  assert.equal(sql(`select private.referral_game_consume('${player}','flappy-race','${used}')`),'t');
  assert.equal(sql(`select balance from private.referral_game_bonus_balances where player_id='${player}'`),'0');
  assert.equal(sql(`select count(*) from private.referral_game_bonus_events where event_type='consumed'`),'2');
  for(const role of ['anon','authenticated','service_role']) assert.equal(sql(`select has_function_privilege('${role}','private.referral_game_consume(uuid,text,uuid)','EXECUTE')`),'f');
 } finally {sql(`drop database ${name} with (force)`,'postgres');}
});

test('game referral codes are tied to verified players and cannot be issued by browser roles', () => {
 sql(`create database ${name}`,'postgres');
 try {
  install();
  const player='11111111-1111-4111-8111-111111111111', unverified='22222222-2222-4222-8222-222222222222';
  sql(`insert into auth.users(id,email_confirmed_at) values ('${player}',now()),('${unverified}',null)`);
  for (const role of ['anon','authenticated']) assert.equal(sql(`select has_function_privilege('${role}','public.referral_issue_game_code(uuid,text,text)','EXECUTE')`),'f');
  assert.equal(sql(`select has_function_privilege('service_role','public.referral_issue_game_code(uuid,text,text)','EXECUTE')`),'t');
  assert.throws(()=>sql(`select public.referral_issue_game_code('${unverified}','flappy-race',repeat('aa',32))`));
  assert.throws(()=>sql(`select public.referral_issue_game_code('${player}','other-game',repeat('aa',32))`));
  assert.throws(()=>sql(`select public.referral_issue_game_code('${player}','flappy-race','bad')`));
  sql(`set role service_role; select public.referral_issue_game_code('${player}','flappy-race',repeat('aa',32))`);
  assert.equal(sql(`select game_slug from private.referral_game_codes where inviter_id='${player}'`),'flappy-race');
  assert.throws(()=>sql(`set role service_role; select public.referral_issue_game_code('${player}','jumping-race',repeat('aa',32))`));
 } finally {sql(`drop database ${name} with (force)`,'postgres');}
});

test('attribution requires a new verified account after capture, prevents self referral and is single use', () => {
 sql(`create database ${name}`,'postgres');
 try {
  install();
  sql('alter table auth.users add column created_at timestamptz not null default clock_timestamp()');
  const inviter='11111111-1111-4111-8111-111111111111',old='22222222-2222-4222-8222-222222222222',fresh='33333333-3333-4333-8333-333333333333',other='44444444-4444-4444-8444-444444444444';
  sql(`insert into auth.users(id,email_confirmed_at,created_at) values ('${inviter}',now(),now()-interval '2 days'),('${old}',now(),now()-interval '1 day')`);
  sql(`select public.referral_issue_game_code('${inviter}','jumping-race',repeat('aa',32))`);
  assert.equal(sql(`select public.referral_capture_game_code(repeat('aa',32),repeat('bb',32))`),'t');
  assert.equal(sql(`select public.referral_capture_game_code(repeat('ff',32),repeat('cc',32))`),'f');
  assert.equal(sql(`select public.referral_claim_game_capture('${inviter}',repeat('bb',32))`),'invalid');
  assert.equal(sql(`select public.referral_claim_game_capture('${old}',repeat('bb',32))`),'invalid');
  sql(`insert into auth.users(id,email_confirmed_at) values ('${fresh}',now()),('${other}',now())`);
  assert.equal(sql(`select public.referral_claim_game_capture('${fresh}',repeat('bb',32))`),'attached');
  assert.equal(sql(`select public.referral_claim_game_capture('${fresh}',repeat('bb',32))`),'attached');
  assert.equal(sql(`select public.referral_claim_game_capture('${other}',repeat('bb',32))`),'invalid');
  assert.equal(sql(`select count(*) from private.referral_game_attributions where invitee_id='${fresh}'`),'1');
  for(const role of ['anon','authenticated']) assert.equal(sql(`select has_function_privilege('${role}','public.referral_claim_game_capture(uuid,text)','EXECUTE')`),'f');
 } finally {sql(`drop database ${name} with (force)`,'postgres');}
});

test('Flappy and Jumping results award only after both human proofs and remain bound to the sharing game', () => {
 sql(`create database ${name}`,'postgres');
 try {
  install();
  const inviter='11111111-1111-4111-8111-111111111111',flappy='22222222-2222-4222-8222-222222222222',jump='33333333-3333-4333-8333-333333333333';
  const fs='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',js='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  sql(`insert into auth.users(id,email_confirmed_at) values ('${inviter}',now()),('${flappy}',now()),('${jump}',now())`);
  const code=sql(`insert into private.referral_game_codes(inviter_id,game_slug,code_hash) values ('${inviter}','race-to-win',decode(repeat('aa',32),'hex')) returning id`);
  sql(`insert into private.referral_game_attributions(invitee_id,code_id) values ('${flappy}','${code}'),('${jump}','${code}')`);
  sql(`insert into private.flappy_runs values ('${fs}','${flappy}','valid',clock_timestamp())`);
  sql(`insert into private.jumping_race_sessions(id,player_id,verification_status,final_verification_status) values ('${js}','${jump}','verified','pending')`);
  sql(`insert into private.jumping_race_results values ('${js}','${jump}','verified',clock_timestamp())`);
  assert.equal(sql(`select count(*) from private.referral_game_bonus_events`),'0');
  sql(`insert into private.flappy_preflight_checks values ('${fs}','${flappy}',now(),now()); insert into private.flappy_final_checks values ('${fs}','${flappy}',now())`);
  sql(`update private.flappy_runs set eligibility='valid' where session_id='${fs}'`);
  assert.equal(sql(`select balance from private.referral_game_bonus_balances where player_id='${inviter}' and game_slug='race-to-win'`),'2');
  sql(`update private.jumping_race_sessions set final_verification_status='verified' where id='${js}'`);
  sql(`update private.jumping_race_results set result_status='verified' where session_id='${js}'`);
  assert.equal(sql(`select balance from private.referral_game_bonus_balances where player_id='${inviter}' and game_slug='race-to-win'`),'4');
  assert.equal(sql(`select count(*) from private.referral_game_bonus_balances where game_slug in ('flappy-race','jumping-race')`),'0');
 } finally {sql(`drop database ${name} with (force)`,'postgres');}
});

test('UTC opportunity reader separates games, free starts, bonus starts and historical hours', () => {
 sql(`create database ${name}`,'postgres');
 try {
  install();
  sql(`create table public.games(id uuid primary key,slug text); create table public.game_sessions(id uuid,user_id uuid,game_id uuid,created_at timestamptz);
    create table private.flappy_sessions(id uuid,player_id uuid,created_at timestamptz);
    alter table private.jumping_race_sessions add column started_at timestamptz`);
  const player='11111111-1111-4111-8111-111111111111',game='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',bonus='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  sql(`insert into auth.users(id) values ('${player}'); insert into public.games values('${game}','race-to-win');
    insert into public.game_sessions values(gen_random_uuid(),'${player}','${game}',clock_timestamp()),('${bonus}','${player}','${game}',clock_timestamp()),(gen_random_uuid(),'${player}','${game}',clock_timestamp()-interval '2 hours');
    insert into private.referral_game_bonus_balances values('${player}','race-to-win',9);
    insert into private.referral_game_bonus_events(player_id,game_slug,session_id,event_type,amount) values('${player}','race-to-win','${bonus}','consumed',-1)`);
  const race=JSON.parse(sql(`select public.referral_game_chances('${player}','race-to-win')`));
  assert.equal(race.freeRemaining,4);assert.equal(race.bonusRemaining,9);assert.equal(race.referralBonuses,0);
  const flappy=JSON.parse(sql(`select public.referral_game_chances('${player}','flappy-race')`));assert.equal(flappy.freeRemaining,5);assert.equal(flappy.bonusRemaining,0);
  for(const role of ['anon','authenticated'])assert.equal(sql(`select has_function_privilege('${role}','public.referral_game_chances(uuid,text)','EXECUTE')`),'f');
 } finally {sql(`drop database ${name} with (force)`,'postgres');}
});

test('Flappy START consumes five UTC free chances before bonus, once per preflight, and rolls back exhaustion', async () => {
 sql(`create database ${name}`,'postgres');
 try {
  install();
  sql(`create table public.games(id uuid primary key,slug text,status text);
   create table public.profiles(user_id uuid,username text);
   create table private.flappy_control(enabled boolean);
   create table private.flappy_sessions(id uuid primary key default gen_random_uuid(),player_id uuid,game_id uuid,version text,seed bigint,starts_at timestamptz,expires_at timestamptz,lease_until timestamptz,status text default 'active',created_at timestamptz default clock_timestamp());
   alter table private.flappy_preflight_checks add column nonce uuid unique, add column expires_at timestamptz`);
  file('../../supabase/migrations/20261216124510_referral_flappy_start.sql');
  const player='11111111-1111-4111-8111-111111111111',game='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  sql(`insert into auth.users(id,email_confirmed_at) values('${player}',now()); insert into public.profiles values('${player}','Fixture'); insert into public.games values('${game}','flappy-race','active'); insert into private.flappy_control values(true); insert into private.referral_game_bonus_balances values('${player}','flappy-race',2)`);
  let firstNonce,firstId;
  for(let i=0;i<7;i++){
   const nonce=sql(`insert into private.flappy_preflight_checks(player_id,nonce,expires_at) values('${player}',gen_random_uuid(),clock_timestamp()+interval '1 hour') returning nonce`);
   const row=JSON.parse(sql(`select public.flappy_start('${player}',1,'flappy-v1','${nonce}')`));
   if(i===0){firstNonce=nonce;firstId=row.sessionId;}
   const balance=Number(sql(`select balance from private.referral_game_bonus_balances where player_id='${player}' and game_slug='flappy-race'`));
   assert.equal(balance, i<5 ? 2 : 6-i);
   const availability=JSON.parse(sql(`select public.flappy_read_availability('${player}')`));
   assert.equal(availability.remaining,Math.max(0,4-i));assert.equal(availability.bonusRemaining,balance);
   assert.ok(availability.activeUntil);

   sql(`update private.flappy_sessions set status='expired' where id='${row.sessionId}'`);
  }
  const repeat=JSON.parse(sql(`select public.flappy_start('${player}',1,'flappy-v1','${firstNonce}')`));assert.equal(repeat.sessionId,firstId);
  const eighth=sql(`insert into private.flappy_preflight_checks(player_id,nonce,expires_at) values('${player}',gen_random_uuid(),clock_timestamp()+interval '1 hour') returning nonce`);
  assert.throws(()=>sql(`select public.flappy_start('${player}',1,'flappy-v1','${eighth}')`));
  assert.equal(sql(`select count(*) from private.flappy_sessions where player_id='${player}'`),'7');
  assert.equal(sql(`select count(*) from private.referral_game_bonus_events where player_id='${player}' and event_type='consumed'`),'2');
  assert.equal(sql(`select consumed_at is null from private.flappy_preflight_checks where nonce='${eighth}'`),'t');
  // Parallel requests for the last available bonus cannot both start a session.
  const {promisify}=await import('node:util');const {execFile}=await import('node:child_process');const run=promisify(execFile);
  sql(`update private.referral_game_bonus_balances set balance=1 where player_id='${player}' and game_slug='flappy-race'`);
  const ninth=sql(`insert into private.flappy_preflight_checks(player_id,nonce,expires_at) values('${player}',gen_random_uuid(),clock_timestamp()+interval '1 hour') returning nonce`);
  const results=await Promise.allSettled([eighth,ninth].map(nonce=>run(bin,[...args,'-d',name,'-c',`select public.flappy_start('${player}',1,'flappy-v1','${nonce}')`],{env,encoding:'utf8'})));
  assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
  assert.equal(sql(`select balance from private.referral_game_bonus_balances where player_id='${player}' and game_slug='flappy-race'`),'0');
  assert.equal(sql(`select count(*) from private.referral_game_bonus_events where player_id='${player}' and event_type='consumed'`),'3');
 } finally {sql(`drop database ${name} with (force)`,'postgres');}
});

test('Jumping charges bonuses only after verified human proof, preserving free priority and START idempotence', () => {
 sql(`create database ${name}`,'postgres');
 try {
  install();
  sql(`create schema extensions; create extension pgcrypto with schema extensions;
    alter table private.jumping_race_sessions alter column id set default gen_random_uuid(), add column session_nonce uuid default gen_random_uuid(), add column started_at timestamptz default clock_timestamp(), add column expires_at timestamptz, add column start_request_id uuid, add column gameplay_version text, add column hour_started_at timestamptz, add column course_seed bigint, add column verification_nonce uuid, add column final_verification_required boolean, add column status text default 'active';
    create table private.jumping_race_control(singleton boolean,enabled boolean);
    create table private.jumping_race_audit_events(session_id uuid,player_id uuid,event_type text);
    create function private.jumping_race_hour_start(timestamptz) returns timestamptz language sql as 'select date_trunc(''hour'',$1)'`);
  file('../../supabase/migrations/20261216124513_referral_jumping_start.sql');
  const player='11111111-1111-4111-8111-111111111111';
  sql(`insert into auth.users(id,email_confirmed_at) values('${player}',now()); insert into private.jumping_race_control values(true,true); insert into private.referral_game_bonus_balances values('${player}','jumping-race',2)`);
  for(let i=0;i<7;i++){
   sql(`update private.jumping_race_sessions set started_at=started_at-interval '2 minutes' where player_id='${player}'`);
   const request=sql('select gen_random_uuid()');
   const session=JSON.parse(sql(`select row_to_json(s) from public.jr_start_session('${player}','${request}') s`));
   const duplicate=JSON.parse(sql(`select row_to_json(s) from public.jr_start_session('${player}','${request}') s`));assert.equal(duplicate.id,session.id);
   const nonce=sql(`select verification_nonce from private.jumping_race_sessions where id='${session.id}'`);
   assert.throws(()=>sql(`select public.jr_verify_session_human('${session.id}','${player}',gen_random_uuid())`));
   assert.equal(Number(sql(`select balance from private.referral_game_bonus_balances where player_id='${player}'`)),i<6?2:1);
   assert.equal(sql(`select public.jr_verify_session_human('${session.id}','${player}','${nonce}')`),'t');
   assert.equal(Number(sql(`select balance from private.referral_game_bonus_balances where player_id='${player}'`)),i<5?2:6-i);
   sql(`update private.jumping_race_sessions set status='expired' where id='${session.id}'`);
  }
  sql(`update private.jumping_race_sessions set started_at=started_at-interval '2 minutes' where player_id='${player}'`);
  assert.throws(()=>sql(`select * from public.jr_start_session('${player}',gen_random_uuid())`));
  assert.equal(sql(`select count(*) from private.referral_game_bonus_events where event_type='consumed'`),'2');
 } finally {sql(`drop database ${name} with (force)`,'postgres');}
});

test('Race To Win START prioritizes UTC free starts, spends bonuses atomically, and deduplicates request IDs', () => {
 sql(`create database ${name}`,'postgres');
 try {
  install();
  sql(`create table public.games(id uuid primary key,slug text,status text);
   create table public.game_sessions(id uuid primary key,user_id uuid,game_id uuid,gameplay_version text,seed bigint,started_at timestamptz,expires_at timestamptz,checkpoint_interval_score integer,activity_lease_expires_at timestamptz,created_at timestamptz default clock_timestamp())`);
  sql(`create table private.test_human_control(allowed boolean); insert into private.test_human_control values(true); create function public.rtw_create_human_check(uuid,uuid,integer,integer) returns boolean language sql as 'select allowed from private.test_human_control'`);
  file('../../supabase/migrations/20261216124516_referral_rtw_start.sql');
  const player='11111111-1111-4111-8111-111111111111',game='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  sql(`insert into auth.users(id,email_confirmed_at) values('${player}',now()); insert into public.games values('${game}','race-to-win','active'); insert into private.referral_game_bonus_balances values('${player}','race-to-win',2)`);
  let firstRequest,firstId;
  for(let i=0;i<7;i++){
   const request=sql('select gen_random_uuid()');
   if(i===5){
    sql('update private.test_human_control set allowed=false');
    assert.throws(()=>sql(`select * from public.rtw_start_referral_session('${player}','race-to-win','rtw-v20',1,'${request}',60,0)`));
    assert.equal(sql(`select count(*) from public.game_sessions where user_id='${player}'`),'5');
    assert.equal(sql(`select balance from private.referral_game_bonus_balances where player_id='${player}'`),'2');
    sql('update private.test_human_control set allowed=true');
   }
   const row=JSON.parse(sql(`select row_to_json(s) from public.rtw_start_referral_session('${player}','race-to-win','rtw-v20',1,'${request}',60,0) s`));
   if(i===0){firstRequest=request;firstId=row.id;assert.equal((Date.parse(row.expires_at)-Date.parse(row.started_at))/1000,900);}
   assert.equal(Number(sql(`select balance from private.referral_game_bonus_balances where player_id='${player}' and game_slug='race-to-win'`)),i<5?2:6-i);
  }
  const repeated=JSON.parse(sql(`select row_to_json(s) from public.rtw_start_referral_session('${player}','race-to-win','rtw-v20',123,'${firstRequest}',60,0) s`));assert.equal(repeated.id,firstId);
  assert.throws(()=>sql(`select * from public.rtw_start_referral_session('${player}','race-to-win','rtw-v20',1,gen_random_uuid(),60,0)`));
  assert.equal(sql(`select count(*) from public.game_sessions where user_id='${player}'`),'7');
  assert.equal(sql(`select count(*) from private.referral_game_bonus_events where player_id='${player}' and game_slug='race-to-win' and event_type='consumed'`),'2');
  for(const role of ['anon','authenticated'])assert.equal(sql(`select has_function_privilege('${role}','public.rtw_start_referral_session(uuid,text,text,bigint,uuid,integer,integer)','EXECUTE')`),'f');
 } finally {sql(`drop database ${name} with (force)`,'postgres');}
});

test('security holds keep referral rewards in review instead of issuing opportunities', () => {
 sql(`create database ${name}`,'postgres');
 try {
  install();const inviter='11111111-1111-4111-8111-111111111111',invitee='22222222-2222-4222-8222-222222222222';
  sql(`insert into auth.users(id,email_confirmed_at) values('${inviter}',now()),('${invitee}',now()); insert into private.test_access_holds values('${invitee}')`);
  const code=sql(`insert into private.referral_game_codes(inviter_id,game_slug,code_hash) values('${inviter}','race-to-win',decode(repeat('aa',32),'hex')) returning id`);
  sql(`insert into private.referral_game_attributions(invitee_id,code_id) values('${invitee}','${code}')`);
  sql(`insert into public.validated_runs values('${invitee}','valid',true,clock_timestamp())`);
  assert.equal(sql(`select status from private.referral_game_attributions where invitee_id='${invitee}'`),'review');
  assert.equal(sql(`select count(*) from private.referral_game_bonus_events`),'0');
 } finally {sql(`drop database ${name} with (force)`,'postgres');}
});

test('parallel Race START requests cannot spend the same bonus twice', async () => {
 const {promisify}=await import('node:util');const {execFile}=await import('node:child_process');const {randomUUID}=await import('node:crypto');const run=promisify(execFile);
 sql(`create database ${name}`,'postgres');
 try {
  install();sql(`create table public.games(id uuid primary key,slug text,status text);
    create table public.game_sessions(id uuid primary key,user_id uuid,game_id uuid,gameplay_version text,seed bigint,started_at timestamptz,expires_at timestamptz,checkpoint_interval_score integer,activity_lease_expires_at timestamptz,created_at timestamptz default clock_timestamp())`);
  sql(`create table private.test_human_control(allowed boolean); insert into private.test_human_control values(true); create function public.rtw_create_human_check(uuid,uuid,integer,integer) returns boolean language sql as 'select allowed from private.test_human_control'`);
  file('../../supabase/migrations/20261216124516_referral_rtw_start.sql');
  const player='11111111-1111-4111-8111-111111111111',game='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  sql(`insert into auth.users(id,email_confirmed_at) values('${player}',now()); insert into public.games values('${game}','race-to-win','active'); insert into private.referral_game_bonus_balances values('${player}','race-to-win',1);
    insert into public.game_sessions(id,user_id,game_id,created_at) select gen_random_uuid(),'${player}','${game}',clock_timestamp() from generate_series(1,5)`);
  const results=await Promise.allSettled(Array.from({length:2},()=>run(bin,[...args,'-d',name,'-c',`select * from public.rtw_start_referral_session('${player}','race-to-win','rtw-v20',1,'${randomUUID()}',60,0)`],{env,encoding:'utf8'})));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(sql(`select balance from private.referral_game_bonus_balances where player_id='${player}' and game_slug='race-to-win'`),'0');
  assert.equal(sql(`select count(*) from public.game_sessions where user_id='${player}'`),'6');
  assert.equal(sql(`select count(*) from private.referral_game_bonus_events where player_id='${player}' and event_type='consumed'`),'1');
 } finally {sql(`drop database ${name} with (force)`,'postgres');}
});

test('synthetic end-to-end referral awards two Flappy starts without enabling legacy monetary referrals', () => {
 sql(`create database ${name}`,'postgres');
 try {
  install();
  sql(`alter table auth.users add column created_at timestamptz not null default clock_timestamp();
   create table public.games(id uuid primary key,slug text,status text); create table public.profiles(user_id uuid,username text);
   create table private.flappy_control(enabled boolean);
   create table private.flappy_sessions(id uuid primary key default gen_random_uuid(),player_id uuid,game_id uuid,version text,seed bigint,starts_at timestamptz,expires_at timestamptz,lease_until timestamptz,status text default 'active',created_at timestamptz default clock_timestamp());
   alter table private.flappy_preflight_checks add column nonce uuid unique, add column expires_at timestamptz`);
  file('../../supabase/migrations/20261216124510_referral_flappy_start.sql');
  const inviter='11111111-1111-4111-8111-111111111111',newPlayer='22222222-2222-4222-8222-222222222222',game='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  sql(`insert into auth.users(id,email_confirmed_at,created_at) values('${inviter}',now(),now()-interval '1 day'); insert into public.games values('${game}','flappy-race','active'); insert into public.profiles values('${inviter}','Fixture'); insert into private.flappy_control values(true)`);
  sql(`select public.referral_issue_game_code('${inviter}','flappy-race',repeat('aa',32))`);
  assert.equal(sql(`select public.referral_capture_game_code(repeat('aa',32),repeat('bb',32))`),'t');
  sql(`insert into auth.users(id,email_confirmed_at) values('${newPlayer}',now())`);
  assert.equal(sql(`select public.referral_claim_game_capture('${newPlayer}',repeat('bb',32))`),'attached');
  sql(`insert into public.validated_runs values('${newPlayer}','valid',false,clock_timestamp())`);
  assert.equal(sql(`select balance from private.referral_game_bonus_balances where player_id='${inviter}' and game_slug='flappy-race'`),'2');
  for(let i=0;i<7;i++){
   const nonce=sql(`insert into private.flappy_preflight_checks(player_id,nonce,expires_at) values('${inviter}',gen_random_uuid(),clock_timestamp()+interval '1 hour') returning nonce`);
   const run=JSON.parse(sql(`select public.flappy_start('${inviter}',1,'flappy-v1','${nonce}')`));
   sql(`update private.flappy_sessions set status='expired' where id='${run.sessionId}'`);
  }
  assert.equal(sql(`select balance from private.referral_game_bonus_balances where player_id='${inviter}' and game_slug='flappy-race'`),'0');
  assert.equal(sql(`select count(*) from private.referral_game_bonus_events where player_id='${inviter}' and event_type='consumed'`),'2');
  assert.equal(sql(`select referral_eligible from public.validated_runs where player_id='${newPlayer}'`),'f');
 } finally {sql(`drop database ${name} with (force)`,'postgres');}
});

test('UTC rollover resets the bonus limit without expiring balances or replaying excess referrals', () => {
 sql(`create database ${name}`,'postgres');
 try {
  install();
  const inviter='11111111-1111-4111-8111-111111111111';
  const invitees=Array.from({length:7},(_,i)=>`22222222-2222-4222-8222-${String(i+1).padStart(12,'0')}`);
  sql(`insert into auth.users(id,email_confirmed_at) values ${[inviter,...invitees].map(id=>`('${id}',now())`).join(',')}`);
  const code=sql(`insert into private.referral_game_codes(inviter_id,game_slug,code_hash) values('${inviter}','flappy-race',decode(repeat('aa',32),'hex')) returning id`);
  sql(`insert into private.referral_game_attributions(invitee_id,code_id) values ${invitees.slice(0,6).map(id=>`('${id}','${code}')`).join(',')}`);
  sql(`insert into public.validated_runs(player_id,eligibility_status,referral_eligible,completed_at) values ${invitees.slice(0,6).map(id=>`('${id}','valid',false,clock_timestamp())`).join(',')}`);
  assert.equal(sql(`select count(*) from private.referral_game_bonus_events where event_type='earned'`),'5');
  const excess=sql(`select invitee_id from private.referral_game_attributions where status='hourly_limit'`);
  sql(`update private.referral_game_bonus_events set created_at=private.referral_utc_hour(clock_timestamp())-interval '1 second' where event_type='earned'`);
  assert.equal(sql(`select balance from private.referral_game_bonus_balances where player_id='${inviter}' and game_slug='flappy-race'`),'10');
  sql(`insert into private.referral_game_attributions(invitee_id,code_id) values('${invitees[6]}','${code}'); insert into public.validated_runs values('${invitees[6]}','valid',false,clock_timestamp())`);
  assert.equal(sql(`select balance from private.referral_game_bonus_balances where player_id='${inviter}' and game_slug='flappy-race'`),'12');
  assert.equal(sql(`select status from private.referral_game_attributions where invitee_id='${excess}'`),'hourly_limit');
  assert.equal(sql(`select count(*) from private.referral_game_bonus_events where invitee_id='${excess}'`),'0');
 } finally {sql(`drop database ${name} with (force)`,'postgres');}
});

test('Flappy awards the referral only after the final proof timestamp, matching the real FINALIZE order', () => {
 sql(`create database ${name}`,'postgres');
 try {
  install();const inviter='11111111-1111-4111-8111-111111111111',invitee='22222222-2222-4222-8222-222222222222',session='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  sql(`insert into auth.users(id,email_confirmed_at) values('${inviter}',now()),('${invitee}',now())`);
  const code=sql(`insert into private.referral_game_codes(inviter_id,game_slug,code_hash) values('${inviter}','flappy-race',decode(repeat('aa',32),'hex')) returning id`);
  sql(`insert into private.referral_game_attributions(invitee_id,code_id) values('${invitee}','${code}');
   insert into private.flappy_preflight_checks(session_id,player_id,verified_at,consumed_at) values('${session}','${invitee}',now(),now());
   insert into private.flappy_final_checks(session_id,player_id,verified_at) values('${session}','${invitee}',null);
   insert into private.flappy_runs(session_id,player_id,eligibility,completed_at) values('${session}','${invitee}','under_review',clock_timestamp())`);
  sql(`update private.flappy_runs set eligibility='valid' where session_id='${session}'`);
  assert.equal(sql(`select count(*) from private.referral_game_bonus_events where event_type='earned'`),'0');
  sql(`update private.flappy_final_checks set verified_at=clock_timestamp() where session_id='${session}'`);
  assert.equal(sql(`select balance from private.referral_game_bonus_balances where player_id='${inviter}' and game_slug='flappy-race'`),'2');
  sql(`update private.flappy_final_checks set verified_at=clock_timestamp() where session_id='${session}'`);
  assert.equal(sql(`select count(*) from private.referral_game_bonus_events where event_type='earned'`),'1');
 } finally {sql(`drop database ${name} with (force)`,'postgres');}
});
