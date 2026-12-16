import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import ts from 'typescript';
const require=createRequire(import.meta.url);
function load({player='11111111-1111-4111-8111-111111111111',held=false,error=null}={}) {
 const compiled={exports:{}}, calls=[];
 const imports={
  'node:crypto':require('node:crypto'), 'next/server':require('next/server'),
  '@/lib/competition/request-body':{readBoundedJson:r=>r.json()},
  '@/lib/competition/server':{getVerifiedPlayerId:async()=>player,NO_STORE_HEADERS:{'Cache-Control':'no-store'}},
  '@/lib/security/auth-401-review':{isGameAccessHeld:async()=>held},
  '@/lib/supabase/admin':{isAdminConfigured:()=>true,createAdminClient:()=>({rpc:async(name,args)=>{calls.push({name,args});return {error}}})}
 };
 const source=readFileSync(new URL('../app/api/referrals/game-code/route.ts',import.meta.url),'utf8');
 new Function('exports','module','require',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(compiled.exports,compiled,name=>name in imports?imports[name]:assert.fail(name));
 return {...compiled.exports,calls};
}
const req=(body,origin='https://play.invalid')=>new Request('https://play.invalid/api/referrals/game-code',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
test('code issuance rejects hostile origin, invalid game and unauthenticated users before storage',async()=>{
 const api=load(); assert.equal((await api.POST(req({game:'flappy-race'},'https://www.invalid'))).status,403);
 assert.equal((await api.POST(req({game:'flappy-race',player:'attacker'}))).status,400);
 assert.equal((await api.POST(req({game:'other'}))).status,400);assert.equal(api.calls.length,0);
 const anonymous=load({player:null});assert.equal((await anonymous.POST(req({game:'flappy-race'}))).status,401);assert.equal(anonymous.calls.length,0);
 const held=load({held:true});assert.equal((await held.POST(req({game:'flappy-race'}))).status,403);assert.equal(held.calls.length,0);
});
test('each link has a server generated token, game scoped to verified identity, with only its hash stored',async()=>{
 for(const game of ['race-to-win','flappy-race','jumping-race']){
  const api=load();const response=await api.POST(req({game}));assert.equal(response.status,200);
  const url=new URL((await response.json()).url);assert.equal(url.origin,'https://www.racetowin.app');assert.equal(url.pathname,'/');
  const token=url.searchParams.get('ref');assert.match(token,/^[A-Za-z0-9_-]{32}$/);
  assert.deepEqual(api.calls[0],{name:'referral_issue_game_code',args:{p_inviter:'11111111-1111-4111-8111-111111111111',p_game:game,p_hash:createHash('sha256').update(token).digest('hex')}});
  assert.ok(!JSON.stringify(api.calls).includes(token));
 }
});
test('database failures do not disclose details or issue links',async()=>{
 const result=await load({error:{message:'sensitive'}}).POST(req({game:'jumping-race'}));assert.equal(result.status,503);assert.doesNotMatch(JSON.stringify(await result.json()),/sensitive/);
});
