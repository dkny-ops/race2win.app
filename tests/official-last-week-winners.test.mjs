import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url);
function load(path,imports) {
 const mod={exports:{}};
 const code=ts.transpileModule(readFileSync(new URL('../'+path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('exports','module','require',code)(mod.exports,mod,n=>imports[n]??assert.fail(n));
 return mod.exports;
}
const schedule=load('lib/competition/weekly-prizes.ts',{});
for(const [path,slug] of [['app/api/leaderboard/last-week/route.ts','race-to-win'],['app/api/flappy-race/leaderboard/last-week/route.ts','flappy-race']]){
 test(slug+' previous week returns no old test names; official weeks use only frozen prize RPC',async()=>{
  const calls=[];
  const db={rpc:async(name,args)=>{calls.push([name,args]);return {data:[{rank:1,username:'OfficialFixture',weeklyTotal:123,amountCents:500}],error:null};}};
  const route=week=>load(path,{'next/server':require('next/server'),'@/lib/competition/weekly-prizes':schedule,'@/lib/competition/scores':{currentNewYorkTournamentWeek:()=>week},'@/lib/supabase/admin':{createAdminClient:()=>db,isAdminConfigured:()=>true},'@/lib/routes':{RACE_TO_WIN_GAME_SLUG:'race-to-win'}});
  const historical=await route('2026-12-21').GET();
  assert.deepEqual(await historical.json(),{tournamentWeek:'2026-12-14',entries:[]});assert.equal(calls.length,0);
  const practice=await route('2027-01-04').GET();
  assert.deepEqual(await practice.json(),{tournamentWeek:'2026-12-28',entries:[]});assert.equal(calls.length,0);
  const official=await route('2027-01-11').GET();
  assert.equal(official.status,200);assert.equal((await official.json()).entries[0].username,'OfficialFixture');
  assert.deepEqual(calls,[['rtw_read_official_last_week_winners',{p_game_slug:slug,p_week:'2027-01-04'}]]);
 });
}
test('Jumping previous week is independent of raw ranking and hidden before inaugural week',()=>{
 const source=readFileSync(new URL('../app/games/jumping-race/scores/page.tsx',import.meta.url),'utf8');
 assert.match(source,/previousWeek < WEEKLY_PRIZE_FIRST_WEEK \? Promise\.resolve\(\{ data: \[\], error: null \}\) : db\.rpc\("rtw_read_official_last_week_winners"/);
 assert.doesNotMatch(source,/jr_weekly_leaderboard", \{ p_week: previousWeek/);
});
