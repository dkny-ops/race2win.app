import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import ts from 'typescript';
const require=createRequire(import.meta.url), {NextRequest}=require('next/server');
function load({authenticated=false,valid=true,failed=false}={}) {
 const compiled={exports:{}}, calls=[];
 const imports={'node:crypto':require('node:crypto'),'next/server':require('next/server'),
  '@/lib/supabase/cookie-options':{referralCaptureCookie:'test-ref'},
  '@/lib/supabase/server':{getVerifiedUserContext:async()=>authenticated?{userId:'already-registered'}:null},
  '@/lib/supabase/admin':{isAdminConfigured:()=>true,createAdminClient:()=>({rpc:async(name,args)=>{calls.push({name,args});return {data:valid,error:failed?{message:'unavailable'}:null}}})}};
 const source=readFileSync(new URL('../app/api/referrals/capture/route.ts',import.meta.url),'utf8');
 new Function('exports','module','require',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(compiled.exports,compiled,name=>name in imports?imports[name]:assert.fail(name));
 return {...compiled.exports,calls};
}
const code='A'.repeat(32), request=(game='flappy-race',token=code)=>new NextRequest(`https://play.racetowin.app/api/referrals/capture?game=${game}&ref=${token}`);
test('capture only uses allowed redirect destinations and stores a host scoped HttpOnly secret',async()=>{
 const api=load(), response=await api.GET(request());assert.equal(response.status,303);assert.equal(response.headers.get('location'),'https://play.racetowin.app/games/flappy-race');
 const cookie=response.cookies.get('test-ref');assert.equal(cookie.httpOnly,true);assert.equal(cookie.path,'/');assert.equal(cookie.sameSite,'lax');
 assert.match(cookie.value,/^[A-Za-z0-9_-]{43}$/);assert.equal(api.calls[0].args.p_code_hash,createHash('sha256').update(code).digest('hex'));
 assert.equal(api.calls[0].args.p_capture_hash,createHash('sha256').update(cookie.value).digest('hex'));
 assert.ok(!JSON.stringify(api.calls).includes(cookie.value));
 const response2=await load().GET(request('https://evil.example'));assert.equal(response2.headers.get('location'),'https://play.racetowin.app/games/race-to-win');
});
test('database failure does not silently discard a referral before signup',async()=>{
 const response=await load({failed:true}).GET(request());assert.equal(response.status,503);assert.equal(response.headers.get('location'),null);assert.equal(response.cookies.get('test-ref'),undefined);
});
test('invalid links, registered players and rejected captures never receive a referral cookie',async()=>{
 const bad=load();let r=await bad.GET(request('flappy-race','bad'));assert.equal(bad.calls.length,0);assert.equal(r.cookies.get('test-ref'),undefined);
 const signed=load({authenticated:true});r=await signed.GET(request());assert.equal(signed.calls.length,0);assert.equal(r.cookies.get('test-ref'),undefined);
 const rejected=load({valid:false});r=await rejected.GET(request());assert.equal(r.cookies.get('test-ref'),undefined);
});
