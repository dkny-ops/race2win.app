// Runs ONLY in the principal Vercel production build. No credentials/cookies,
// score writes, fake users, rewards or privileged operations are supplied.
import assert from "node:assert/strict";
import test from "node:test";
if(process.env.VERCEL_ENV!=="production")throw new Error("Principal Vercel production verification only");
const base="https://play.racetowin.app";
async function get(path){return fetch(base+path,{signal:AbortSignal.timeout(15000),redirect:"manual",cache:"no-store"});}
async function post(path,origin=base){return fetch(base+path,{method:"POST",signal:AbortSignal.timeout(15000),redirect:"manual",headers:{origin,"content-type":"application/json"},body:"{}"});}
test("live public Flappy status is bounded, game-isolated, and never enables automatic payments; RTW remains available",async()=>{
 const [ranking,tournament,rtw,bad]=await Promise.all([get("/api/flappy-race/leaderboard"),get("/api/flappy-race/tournament"),get("/api/leaderboard"),get("/api/flappy-race/tournament?week=bad")]);
 assert.equal(ranking.status,200);const board=await ranking.json();assert.equal(board.game,"flappy-race");assert.equal(typeof board.officialEnabled,"boolean");assert.ok(Array.isArray(board.entries));
 for(const row of board.entries)assert.deepEqual(Object.keys(row).sort(),["rank","reviewRequired","username","weeklyTotal"].sort());
 assert.equal(tournament.status,200);const closed=await tournament.json();assert.equal(typeof closed.prizesEnabled,"boolean");assert.equal(closed.paymentsEnabled,false);assert.ok(Array.isArray(closed.winners));
 if(closed.prizesEnabled){assert.equal(typeof closed.prizeEffectiveAt,"string");assert.match(closed.prizeEffectiveAt,/^20\d{2}-\d{2}-\d{2}T/);assert.match(closed.prizeInauguralWeekStart,/^20\d{2}-\d{2}-\d{2}$/);}
 assert.equal(rtw.status,200);assert.equal((await rtw.json()).game.slug,"race-to-win");assert.equal(bad.status,400);
});
test("live unauthenticated START/CHECKPOINT/FINALIZE and raw score POST never write",async()=>{
 const results=await Promise.all(["start","checkpoint","finalize"].map(action=>post("/api/flappy-race/sessions/"+action)));
 for(const response of results){assert.equal(response.status,401);assert.equal((await response.json()).code,"unauthenticated");}
 assert.equal((await post("/api/flappy-race/leaderboard")).status,403);
});
test("Flappy owner review and closure APIs conceal unauthenticated access and reject cross-origin requests",async()=>{
 for(const route of ["/api/admin/flappy-race/review","/api/admin/flappy-race/close-week"]){
  assert.equal((await post(route)).status,404);
  // During a safe rolling deployment the previous 404 and the new explicit 403
  // are both fail-closed for a hostile origin. The deployed route must never
  // accept a cross-origin owner mutation.
  assert.ok([403,404].includes((await post(route,"https://invalid.example")).status));
 }
});
test("Cloudflare independently challenges unauthenticated access to the Flappy admin page",async()=>{
 const response=await get("/admin/prize-review/flappy-race");
 assert.equal(response.status,403);
 assert.equal(response.headers.get("cf-mitigated"),"challenge");
 assert.match(response.headers.get("content-type")??"",/^text\/html\b/i);
});
