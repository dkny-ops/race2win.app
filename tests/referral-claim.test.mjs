import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';import {createHash} from 'node:crypto';import ts from 'typescript';
const require=createRequire(import.meta.url),{NextRequest}=require('next/server');
function load({user='11111111-1111-4111-8111-111111111111',quota=true,error=null}={}){
 const c={exports:{}},calls=[];const imports={'node:crypto':require('node:crypto'),'next/server':require('next/server'),
 '@/lib/competition/server':{getVerifiedPlayerId:async()=>user,consumeCompetitionActionRateLimit:async()=>quota,NO_STORE_HEADERS:{'Cache-Control':'no-store'},hasEmptyBoundedBody:async r=>(await r.text())===''},
 '@/lib/supabase/cookie-options':{referralCaptureCookie:'test-ref'},'@/lib/supabase/admin':{isAdminConfigured:()=>true,createAdminClient:()=>({rpc:async(name,args)=>{calls.push({name,args});return {data:'attached',error}}})}};
 const src=readFileSync(new URL('../app/api/referrals/claim/route.ts',import.meta.url),'utf8');new Function('exports','module','require',ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(c.exports,c,n=>n in imports?imports[n]:assert.fail(n));return {...c.exports,calls};
}
const token='B'.repeat(43);function req({origin='https://play.invalid',cookie=`test-ref=${token}`,body}={}){return new NextRequest('https://play.invalid/api/referrals/claim',{method:'POST',headers:{origin,cookie},...(body?{body}: {})});}
test('retry claim requires same-origin, empty body, authenticated identity and a valid capture',async()=>{
 const bad=load();assert.equal((await bad.POST(req({origin:'https://www.invalid'}))).status,403);assert.equal((await bad.POST(req({body:'x'}))).status,400);assert.equal(bad.calls.length,0);
 const anon=load({user:null});assert.equal((await anon.POST(req())).status,401);assert.equal(anon.calls.length,0);
 const blocked=load({quota:false});assert.equal((await blocked.POST(req())).status,429);assert.equal(blocked.calls.length,0);
 const missing=load();assert.equal((await missing.POST(req({cookie:''}))).status,204);assert.equal(missing.calls.length,0);
});
test('successful retry uses a hashed capture and failure preserves the cookie',async()=>{
 const api=load(),response=await api.POST(req());assert.equal(response.status,204);assert.equal(response.cookies.get('test-ref').value,'');
 assert.deepEqual(api.calls,[{name:'referral_claim_game_capture',args:{p_player:'11111111-1111-4111-8111-111111111111',p_capture_hash:createHash('sha256').update(token).digest('hex')}}]);
 const failed=await load({error:{}}).POST(req());assert.equal(failed.status,503);assert.equal(failed.cookies.get('test-ref'),undefined);
});
