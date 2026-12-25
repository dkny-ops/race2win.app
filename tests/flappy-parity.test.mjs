import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
const require=createRequire(import.meta.url);
function load(path,imports={}){
 const m={exports:{}};
 const code=ts.transpileModule(readFileSync(new URL("../"+path,import.meta.url),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 new Function("exports","module","require",code)(m.exports,m,n=>n in imports?imports[n]:n==="./engine-v2"?load("lib/game/flappy/engine-v2.ts",{"./engine":engine}):n==="./engine-v3"?load("lib/game/flappy/engine-v3.ts",{"./engine":engine}):n==="./engine-v4"?load("lib/game/flappy/engine-v4.ts",{"./engine":engine}):n==="./engine-v5"?load("lib/game/flappy/engine-v5.ts",{"./engine":engine}):n==="@/components/game/flappy-admin-controls"?{FlappyAdminControls:()=>null,FlappyWeekCloseControl:()=>null}:n==="@/lib/game/flappy/tournament"?{previousFlappyWeek:()=>"2026-10-19"}:require(n));return m.exports;
}
const engine=load("lib/game/flappy/engine.ts");
const audit=load("lib/game/flappy/admin-review.ts",{"server-only":{},"./engine":engine});
test("admin replay checks persisted collision, score, version and digest without leaking inputs",()=>{
 const state=engine.replayFlappy(42,[],100);
 const row={status:"finalized",version:"flappy-v1",seed:42,inputs:[],tick:state.tick,collision_tick:state.tick,score:state.score,digest:createHash("sha256").update("[]").digest("hex")};
 const result=audit.summarizeFlappyAudit(row);
 assert.equal(result.replayMatches,true);assert.equal(result.humanVerification,"not_established");
 assert.equal("seed" in result,false);assert.equal("inputs" in result,false);
 for(const change of [{score:999},{tick:state.tick+1},{digest:"0".repeat(64)},{version:"unknown"},{inputs:[99]}])assert.equal(audit.summarizeFlappyAudit({...row,...change}).replayMatches,false);
 assert.equal(audit.summarizeFlappyAudit({...row,seed:null,inputs:null}).replayMatches,null);
});
test("official transport sets bounded timeout and refuses unavailable service",async()=>{
 const client=load("lib/game/flappy/official-client.ts",{"./engine":engine,"./availability":load("lib/game/flappy/availability.ts")});
 const original=globalThis.fetch;
 let calls=0;
 try{
  globalThis.fetch=async(url,options)=>{calls++;assert.ok(options.signal instanceof AbortSignal);assert.equal(options.credentials,"same-origin");assert.equal(options.body,"{}");return new Response("{}",{status:503});};
  await assert.rejects(client.startFlappyOfficial());assert.equal(calls,1);
 }finally{globalThis.fetch=original;}
});
test("Flappy admin review requires owner authorization and is read-only",async()=>{
 const source=readFileSync(new URL("../app/admin/prize-review/flappy-race/page.tsx",import.meta.url),"utf8");
 assert.match(source,/getAuthorizedPrizeAdmin/);
 assert.match(source,/if \(!auth\) notFound\(\)/);
 assert.match(source,/\.eq\("game_id",gameId\)/);
 assert.match(source,/BUSCAR JUGADOR/);
 assert.match(source,/flappy-race\/players/);
 const overview=readFileSync(new URL("../components/game/weekly-admin-overview.tsx",import.meta.url),"utf8");
 assert.match(source,/effectiveRank<1 \|\| candidate\.effectiveRank>3/);
 assert.match(source,/flappy_admin_read_prize_cases/);
 assert.match(overview,/reviewCards\.filter\(c=>c\.rank>=1&&c\.rank<=3/);
 assert.match(overview,/Premio previsto/);
 assert.match(overview,/TOP 7 DE CADA DÍA/);
 assert.match(source,/Ver replays del Top 7 de cada día/);
 assert.doesNotMatch(source,/<h2>PARTIDAS DE JUGADORES<\/h2>/);
 const searchPage=readFileSync(new URL("../app/admin/prize-review/flappy-race/players/page.tsx",import.meta.url),"utf8");
 const searchApi=readFileSync(new URL("../app/api/admin/flappy-race/players/route.ts",import.meta.url),"utf8");
 assert.match(searchPage,/getAuthorizedPrizeAdmin/);
 assert.match(searchPage,/PlayersReview game="flappy-race"/);
 assert.match(searchApi,/getAuthorizedPrizeAdmin/);
 assert.match(searchApi,/\.eq\("slug","flappy-race"\)/);
 assert.match(searchApi,/\.eq\("game_id",game.id\)/);
 assert.doesNotMatch(searchApi,/admin\.from\("prize_balances"\)/);
 assert.match(source,/admin\.rpc\("flappy_admin_read_prize_cases"/);
 assert.doesNotMatch(source,/admin\.rpc\("(?:flappy_admin_allocate_prize|flappy_decide_prize_candidate)"/);
 assert.doesNotMatch(source,/\.insert\(|\.update\(|\.delete\(|\.upsert\(/);
});
test("Flappy retained-run review and weekly closure routes delegate to the owner-gated mutation",()=>{
 const review=readFileSync(new URL("../app/api/admin/flappy-race/review/route.ts",import.meta.url),"utf8");
 const close=readFileSync(new URL("../app/api/admin/flappy-race/close-week/route.ts",import.meta.url),"utf8");
 const panel=readFileSync(new URL("../app/admin/prize-review/flappy-race/page.tsx",import.meta.url),"utf8");
 assert.match(review,/mutateFlappyAdmin\("review", request\)/);
 assert.match(close,/mutateFlappyAdmin\("close-week", request\)/);
 assert.match(panel,/PARTIDAS RETENIDAS ANTES DEL CIERRE/);
 assert.match(panel,/FlappyAdminControls/);
});
test("official client accepts server clock scheduling and rejects a missing server clock",async()=>{
 const client=load("lib/game/flappy/official-client.ts",{"./engine":engine,"./availability":load("lib/game/flappy/availability.ts")});
 const original=globalThis.fetch;
 const session={sessionId:"11111111-1111-4111-8111-111111111111",version:"flappy-v5",seed:42,serverNow:"2026-10-26T04:00:00Z",startsAt:"2026-10-26T04:00:03Z",expiresAt:"2026-10-26T04:10:03Z"};
 try{
  globalThis.fetch=async()=>Response.json(session);assert.equal((await client.startFlappyOfficial()).serverNow,session.serverNow);
  globalThis.fetch=async()=>Response.json({...session,serverNow:undefined});await assert.rejects(client.startFlappyOfficial());
 }finally{globalThis.fetch=original;}
});


test("FlappyRace terminal overlay has no Extra Life and removes stale public score copy",()=>{
 const source=readFileSync(new URL("../components/game/flappy-verified-canvas.tsx",import.meta.url),"utf8");
 assert.doesNotMatch(source,/FlappyRewardOptions|rewardExpanded|EXTRA LIFE/);
 assert.match(source,/PLAY AGAIN/);
 assert.doesNotMatch(source,/In-progress score · awaiting validation/);
 assert.doesNotMatch(source,/Only verified, reviewed official results count\. No withdrawable prizes\./);
});

test("Flappy warms its soundtrack before PLAY instead of loading it during the first game frames",()=>{
 const source=readFileSync(new URL("../components/game/flappy-verified-canvas.tsx",import.meta.url),"utf8");
 const audio=readFileSync(new URL("../components/layout/site-audio.tsx",import.meta.url),"utf8");
 assert.match(source,/<AudioPlayer channel="flappy"[\s\S]*preload="auto"/);
 assert.match(audio,/preload\?: "none" \| "metadata" \| "auto"/);
 assert.match(audio,/element\.preload=preload; element\.src=SOURCES\[channel\]/);
});

test("Flappy preserves its prepared backdrop and schedules a recovery frame before rendering",()=>{
 const source=readFileSync(new URL("../components/game/flappy-verified-canvas.tsx",import.meta.url),"utf8");
 assert.match(source,/forestLayer/);
 assert.match(source,/ctx\.drawImage\(forest,0,0\)/);
 assert.match(source,/function draw\(time: number\) \{\s*\/\/ Schedule first:[\s\S]*raf=requestAnimationFrame\(draw\)/);
});


test("FlappyRace public page keeps the weekly ranking but omits the weekly closure panel",()=>{
 const source=readFileSync(new URL("../components/game/flappy-race-page.tsx",import.meta.url),"utf8");
 assert.match(source,/FlappyRankingTable/);
 assert.doesNotMatch(source,/FlappyTournamentStatus/);
});


test("FlappyRace ranking keeps live rows and pagination without public tournament policy copy",()=>{
 const source=readFileSync(new URL("../components/scores/flappy-ranking.tsx",import.meta.url),"utf8");
 assert.match(source,/FlappyRankingTable/);
 assert.match(source,/scores-pagination/);
 assert.doesNotMatch(source,/MONDAY–SUNDAY · NEW YORK TIME/);
 assert.doesNotMatch(source,/Authenticated official runs\. Only results approved after review count toward the ranking\./);
 assert.doesNotMatch(source,/Your weekly score sums your best 7 verified scores each day\./);
});


test("FlappyRace shows the public leaderboard before the authenticated personal weekly score",()=>{
 const page=readFileSync(new URL("../components/game/flappy-race-page.tsx",import.meta.url),"utf8");
 const board=page.indexOf("<FlappyRankingTable");
 const personal=page.indexOf("<FlappyPersonalWeeklyScore");
 assert.ok(board>=0 && personal>board);
 const ranking=readFileSync(new URL("../components/scores/flappy-ranking.tsx",import.meta.url),"utf8");
 assert.match(ranking,/>LEADERBOARD<\/h2>/);
});
