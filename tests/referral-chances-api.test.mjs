import assert from 'node:assert/strict';import test from 'node:test';import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';import ts from 'typescript';
const require=createRequire(import.meta.url),{NextRequest}=require('next/server');
function load({user='11111111-1111-4111-8111-111111111111',held=false,error=null,data={freeRemaining:3,bonusRemaining:4,referralBonuses:2,resetAt:'2026-12-16T04:00:00Z'}}={}) {
 const c={exports:{}},calls=[];const imports={'next/server':require('next/server'),'@/lib/competition/server':{getVerifiedPlayerId:async()=>user,NO_STORE_HEADERS:{'Cache-Control':'no-store'}},'@/lib/security/auth-401-review':{isGameAccessHeld:async()=>held},'@/lib/supabase/admin':{isAdminConfigured:()=>true,createAdminClient:()=>({rpc:async(name,args)=>{calls.push({name,args});return {data,error}}})}};
 const src=readFileSync(new URL('../app/api/referrals/chances/route.ts',import.meta.url),'utf8');new Function('exports','module','require',ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(c.exports,c,n=>n in imports?imports[n]:assert.fail(n));return {...c.exports,calls};
}
const req=q=>new NextRequest('https://play.invalid/api/referrals/chances?'+q);
test('chance reader binds identity server-side and rejects injected player or game',async()=>{
 for(const query of ['game=other','game=flappy-race&player=someone','game=flappy-race&game=jumping-race']){const api=load();assert.equal((await api.GET(req(query))).status,400);assert.equal(api.calls.length,0)}
 const anonymous=load({user:null});assert.equal((await anonymous.GET(req('game=flappy-race'))).status,401);assert.equal(anonymous.calls.length,0);
 const api=load();assert.equal((await api.GET(req('game=jumping-race'))).status,200);assert.deepEqual(api.calls,[{name:'referral_game_chances',args:{p_player:'11111111-1111-4111-8111-111111111111',p_game:'jumping-race'}}]);
});
test('chance reader fails closed on held accounts, database failures and malformed data',async()=>{
 assert.equal((await load({held:true}).GET(req('game=flappy-race'))).status,403);
 assert.equal((await load({error:{}}).GET(req('game=flappy-race'))).status,503);
 for(const data of [{freeRemaining:6,bonusRemaining:0,referralBonuses:0,resetAt:'2026-12-16T04:00:00Z'},{freeRemaining:5,bonusRemaining:-1,referralBonuses:0,resetAt:'2026-12-16T04:00:00Z'},{freeRemaining:5,bonusRemaining:0,referralBonuses:6,resetAt:'2026-12-16T04:00:00Z'}])assert.equal((await load({data}).GET(req('game=flappy-race'))).status,503);
});
