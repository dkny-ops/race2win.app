// Applies checked-in migrations to a disposable native Windows PostgreSQL.
// pg_cron is unavailable on Windows: only scheduler registration is stubbed;
// no scheduling behavior is claimed as tested.
import test from 'node:test';import ts from 'typescript';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';import {readdirSync,readFileSync} from 'node:fs';import {fileURLToPath} from 'node:url';
const bin=process.env.PSQL_BIN||'psql';if(process.env.PGHOST&&process.env.PGHOST!=='127.0.0.1')throw Error('Local PostgreSQL only');if(process.env.PGPORT&&process.env.PGPORT!=='55439')throw Error('Local PostgreSQL only');
const env={...process.env};delete env.PGSERVICE;delete env.PGSERVICEFILE;const db=`referral_full_${process.pid}_${Date.now()}`;
const args=['-X','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','55439','-U','postgres'];
const sql=(q,d=db)=>execFileSync(bin,[...args,'-d',d,'-c',q],{env,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const file=(path)=>execFileSync(bin,[...args,'-d',db,'-1','-f',fileURLToPath(new URL(path,import.meta.url))],{env,encoding:'utf8',stdio:['ignore','pipe','pipe']});
test('game migrations apply on PostgreSQL using documented production-schema fixtures',()=>{
 sql(`create database ${db}`,'postgres');try{
  file('../../supabase/verification/local-auth-bootstrap.sql');
  sql(`alter table auth.users add column email text, add column created_at timestamptz default clock_timestamp(), add column banned_until timestamptz, add column deleted_at timestamptz;
    insert into auth.users(id,email_confirmed_at,email) values ('89565250-aafb-4508-a945-39cb329a5650',now(),'test1@example.invalid'),('9a216afd-7447-41d2-a7d0-e701cd579d14',now(),'test2@example.invalid');
    create function auth.role() returns text language sql stable as 'select current_setting(''request.jwt.claim.role'',true)';
    create schema extensions; create extension pgcrypto with schema extensions;
    create schema cron; create table cron.job(jobid bigint generated always as identity,jobname text,schedule text,command text,active boolean default true);
    create function cron.schedule(text,text,text) returns bigint language sql as 'insert into cron.job(jobname,schedule,command) values ($1,$2,$3) returning jobid';
    create function cron.unschedule(bigint) returns boolean language sql as 'delete from cron.job where jobid=$1 returning true'`);
  const dir=new URL('../../supabase/migrations/',import.meta.url);
  for(const name of readdirSync(dir).filter(n=>/^\d+_.+\.sql$/.test(n)).sort()){
   try {
    // This owner-specific activation is intentionally not run in synthetic tests.
    if(name==='20261026042207_flappy_activate_reviewed_nonfinancial_competition.sql') continue;
    // This no-DDL production fingerprint is expected to reject a synthetic DB.
    if(name==='20261102002233_reconcile_production_provenance.sql') continue;
    if(name==='20261026202556_harden_private_financial_support_rls.sql') {
     // These predecessor tables exist in production but their original DDL is absent from the repository.
     // Structure and constraints are taken from read-only production metadata; no real rows are copied.
     sql(`create table private.winner_contact_closures(winner_id uuid primary key references public.provisional_winners(id),closed_by uuid not null,closed_at timestamptz not null default now(),reason text not null default 'owner_reported_paid');
       create table private.winner_owner_verifications(winner_id uuid primary key references public.provisional_winners(id),email_checked_at timestamptz,email_checked_by uuid,paid_checked_at timestamptz,paid_checked_by uuid)`);
    }
    if(name==='20261018234105_expire_unfinished_race_sessions_after_one_hour.sql'){
      const source=readFileSync(new URL(name,dir),'utf8').replace(/^create extension if not exists pg_cron with schema pg_catalog;\s*/i,'');
      execFileSync(bin,[...args,'-d',db,'-1','-f','-'],{env,input:source,encoding:'utf8',stdio:['pipe','pipe','pipe']});
    } else file('../../supabase/migrations/'+name);
   } catch(error){throw new Error(`Migration ${name} failed: ${error.stderr?.toString() ?? error.message}`)}
  }
  // Exercise actual checked-in game tables and constraints with synthetic users.
  const player='11111111-1111-4111-8111-111111111111';
  sql(`insert into auth.users(id,email,email_confirmed_at) values ('${player}','fixture@example.invalid',now());
    insert into public.profiles(user_id,username) values('${player}','FixturePlayer');
    insert into public.games(slug,display_name,status) values('flappy-race','Flappy Race','active') on conflict(slug) do update set status='active';
    update private.flappy_control set enabled=true; update private.jumping_race_control set enabled=true;
    insert into private.referral_game_bonus_balances(player_id,game_slug,balance) values ('${player}','race-to-win',2),('${player}','flappy-race',2),('${player}','jumping-race',2)`);
  for(let i=0;i<7;i++){
   const id=sql('select gen_random_uuid()');
   const row=sql(`set request.jwt.claim.role='service_role'; select id from public.rtw_start_referral_session('${player}','race-to-win','rtw-v20',1,'${id}',60,0)`);
   assert.match(row,/^[a-f0-9-]{36}$/);
  }
  assert.equal(sql(`select balance from private.referral_game_bonus_balances where player_id='${player}' and game_slug='race-to-win'`),'0');
  for(let i=0;i<7;i++){
   const nonce=JSON.parse(sql(`select public.flappy_create_preflight('${player}')`)).nonce;
   const run=JSON.parse(sql(`select public.flappy_start('${player}',1,'flappy-v1','${nonce}')`));
   sql(`update private.flappy_sessions set status='expired' where id='${run.sessionId}'`);
  }
  assert.equal(sql(`select balance from private.referral_game_bonus_balances where player_id='${player}' and game_slug='flappy-race'`),'0');
  for(let i=0;i<7;i++){
   sql(`update private.jumping_race_sessions set started_at=started_at-interval '2 minutes' where player_id='${player}'`);
   const id=sql('select gen_random_uuid()');
   const row=JSON.parse(sql(`select row_to_json(s) from public.jr_start_session('${player}','${id}') s`));
   const nonce=sql(`select verification_nonce from private.jumping_race_sessions where id='${row.id}'`);
   assert.equal(sql(`select public.jr_verify_session_human('${row.id}','${player}','${nonce}')`),'t');
   sql(`update private.jumping_race_sessions set status='expired' where id='${row.id}'`);
  }
  assert.equal(sql(`select balance from private.referral_game_bonus_balances where player_id='${player}' and game_slug='jumping-race'`),'0');
  // A server-computed collision and the real final-proof RPC must grant a
  // single nonfinancial bonus after the database verifies its evidence.
  const inviter='55555555-5555-4555-8555-555555555555',invitee='66666666-6666-4666-8666-666666666666';
  sql(`insert into auth.users(id,email,email_confirmed_at,created_at) values('${inviter}','inviter@example.invalid',now(),now()-interval '1 day'); insert into public.profiles(user_id,username) values('${inviter}','FixtureInviter')`);
  sql(`select public.referral_issue_game_code('${inviter}','flappy-race',repeat('aa',32))`);
  assert.equal(sql(`select public.referral_capture_game_code(repeat('aa',32),repeat('bb',32))`),'t');
  sql(`insert into auth.users(id,email,email_confirmed_at) values('${invitee}','invitee@example.invalid',now()); insert into public.profiles(user_id,username) values('${invitee}','FixtureInvitee')`);
  assert.equal(sql(`select public.referral_claim_game_capture('${invitee}',repeat('bb',32))`),'attached');
  sql(`update private.referral_game_attributions set created_at=clock_timestamp()-interval '10 seconds' where invitee_id='${invitee}'`);
  const engineModule={exports:{}};const engineSrc=readFileSync(new URL('../../lib/game/flappy/engine.ts',import.meta.url),'utf8');
  new Function('exports','module',ts.transpileModule(engineSrc,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(engineModule.exports,engineModule);
  const replay=engineModule.exports.replayFlappy(1,[],100);assert.equal(replay.dead,true);
  const preflight=JSON.parse(sql(`select public.flappy_create_preflight('${invitee}')`)).nonce;
  const flappyRun=JSON.parse(sql(`select public.flappy_start('${invitee}',1,'flappy-v1','${preflight}')`));
  sql(`update private.flappy_sessions set starts_at=now()-interval '2 seconds',expires_at=now()+interval '598 seconds',lease_until=now()+interval '15 seconds' where id='${flappyRun.sessionId}'`);
  const digest=createHash('sha256').update('[]').digest('hex');
  const saved=JSON.parse(sql(`select public.flappy_record_evidence('${invitee}','${flappyRun.sessionId}','finalize',0,'{}'::integer[],${replay.tick},'${digest}',${replay.score})`));
  assert.equal(saved.eligibility,'under_review');
  assert.equal(sql(`select count(*) from private.referral_game_bonus_events where invitee_id='${invitee}'`),'0');
  const finalCheck=JSON.parse(sql(`select public.flappy_create_final_check('${invitee}','${flappyRun.sessionId}')`));
  const finalResult=JSON.parse(sql(`select public.flappy_verify_final_check('${invitee}','${flappyRun.sessionId}','${finalCheck.nonce}')`));
  assert.equal(finalResult.eligibility,'valid');
  assert.equal(sql(`select balance from private.referral_game_bonus_balances where player_id='${inviter}' and game_slug='flappy-race'`),'2');
  assert.equal(sql(`select count(*) from private.referral_game_bonus_events where invitee_id='${invitee}' and event_type='earned'`),'1');
  for(const signature of ['public.rtw_start_referral_session(uuid,text,text,bigint,uuid,integer,integer)','public.flappy_start(uuid,bigint,text,uuid)','public.jr_start_session(uuid,uuid)']){
   assert.equal(sql(`select has_function_privilege('anon','${signature}','EXECUTE')`),'f');
   assert.equal(sql(`select has_function_privilege('authenticated','${signature}','EXECUTE')`),'f');
  }
 } finally {sql(`drop database ${db} with (force)`,'postgres')}
});
