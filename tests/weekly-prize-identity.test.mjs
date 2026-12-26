import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url);
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const actor='11111111-1111-4111-8111-111111111111';
const player='22222222-2222-4222-8222-222222222222';
const week='2027-01-04';
const body={game:'jumping-race',week,playerId:player,confirmedManualMatch:true};
function load(path,imports){
 const compiled={exports:{}};
 const source=ts.transpileModule(read(path),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('exports','module','require',source)(compiled.exports,compiled,n=>n in imports?imports[n]:assert.fail(n));
 return compiled.exports;
}
const request=(input=body,origin='https://test.invalid')=>new Request('https://test.invalid/api/admin/weekly-prize-identity',{
 method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(input)
});
function identity({authorized=true,eligible=true}={}){
 const calls=[];
 const api=load('app/api/admin/weekly-prize-identity/route.ts',{
  'next/server':require('next/server'),
  '@/lib/security/prize-admin':{getAuthorizedPrizeAdmin:async()=>authorized?{
   context:{userId:actor},admin:{rpc:async(name,args)=>{calls.push({name,args});return {data:{eligible,verified:eligible&&args.p_confirm,checkedAt:null},error:null};}}
  }:null},
  '@/lib/competition/server':{isUuid:v=>v===player,NO_STORE_HEADERS:{'cache-control':'no-store'},readBoundedJson:r=>r.json()},
  '@/lib/game/flappy/tournament':{parseFlappyWeek:v=>v===week?week:null}
 });
 return {api,calls};
}
test('weekly identity confirmation: owner and same origin required, no caller actor, amount or code',async()=>{
 const denied=identity({authorized:false});assert.equal((await denied.api.POST(request())).status,404);assert.equal(denied.calls.length,0);
 const cross=identity();assert.equal((await cross.api.POST(request(body,'https://evil.invalid'))).status,403);assert.equal(cross.calls.length,0);
 for(const invalid of [{...body,confirmedManualMatch:false},{...body,actor},{...body,amountCents:500},{...body,code:'123456'},{...body,game:'fake'},{...body,week:'invalid'}]){
  const x=identity();assert.equal((await x.api.POST(request(invalid))).status,400);assert.equal(x.calls.length,0);
 }
});
test('weekly identity is specific to game, week and player; a read never confirms anything',async()=>{
 const {api,calls}=identity();
 const r=await api.GET(new Request('https://test.invalid/api/admin/weekly-prize-identity?'+new URLSearchParams({game:body.game,week,playerId:player})));
 assert.equal((await r.json()).verified,false);
 assert.equal(calls[0].args.p_confirm,false);
 assert.equal((await api.POST(request())).status,200);
 assert.deepEqual(calls[1],{name:'rtw_weekly_prize_identity',args:{p_actor:actor,p_game:body.game,p_week:week,p_player:player,p_confirm:true}});
 const rejected=identity({eligible:false});assert.equal((await rejected.api.POST(request())).status,409);
});
function contacts({authenticated=true,paymentReady=false,claims=[{game:'race-to-win',week,rankPosition:1,prizeCents:500},{game:'flappy-race',week,rankPosition:2,prizeCents:300},{game:'jumping-race',week,rankPosition:3,prizeCents:200}]}={}){
 const calls=[];
 const schedule=load('lib/competition/weekly-prizes.ts',{});
 const api=load('app/api/prizes/winner-contact/route.ts',{
  'next/server':require('next/server'),'@/lib/competition/weekly-prizes':schedule,
  '@/lib/competition/server':{getVerifiedPlayerId:async()=>authenticated?player:null,getWhatsAppClaimUrl:(_,game,context)=>'https://wa.me/10000000000?'+encodeURIComponent(JSON.stringify({game,context})),NO_STORE_HEADERS:{}},
  '@/lib/supabase/admin':{isAdminConfigured:()=>true,createAdminClient:()=>({
   rpc:async(name,args)=>{calls.push({name,args});return {data:{claims,paymentReady},error:null};},
   from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{username:'TestPlayer'},error:null})})})})
  })}
 });
 return {api,calls};
}
test('all three top-three claims produce individual contact buttons independently of payout threshold',async()=>{
 const {api,calls}=contacts();
 const response=await api.GET();assert.equal(response.status,200);
 const data=await response.json();assert.equal(data.claims.length,3);
 assert.equal(data.claims[2].gameName,'Jumping Race');assert.equal(data.claims[2].prizeCents,200);assert.equal(data.paymentWhatsappUrl,null);
 assert.deepEqual(calls,[{name:'rtw_weekly_prize_contacts',args:{p_player:player}}]);
 const paid=await (await contacts({paymentReady:true,claims:[]}).api.GET()).json();assert.ok(paid.paymentWhatsappUrl);assert.equal(paid.claims.length,0);
 const invalid=await (await contacts({claims:[{game:'flappy-race',week,rankPosition:1,prizeCents:1500}]}).api.GET()).json();assert.equal(invalid.claims.length,0);
 const archived=await (await contacts({claims:[{game:'flappy-race',week:'2026-12-14',rankPosition:1,prizeCents:500}]}).api.GET()).json();assert.equal(archived.claims.length,0);
 const anonymous=contacts({authenticated:false});assert.equal((await anonymous.api.GET()).status,401);assert.equal(anonymous.calls.length,0);
});
