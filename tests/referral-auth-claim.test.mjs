import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';import {createHash} from 'node:crypto';import ts from 'typescript';
const require=createRequire(import.meta.url),{NextRequest}=require('next/server');
function load({otpError=false,dbError=false}={}) {
 const compiled={exports:{}},calls=[];
 const imports={'node:crypto':require('node:crypto'),'next/server':require('next/server'),
  '@supabase/ssr':{createServerClient:()=>({auth:{verifyOtp:async()=>otpError?{error:{}}:{data:{user:{id:'11111111-1111-4111-8111-111111111111'}},error:null}}})},
  '@/lib/supabase/admin':{isAdminConfigured:()=>true,createAdminClient:()=>({rpc:async(name,args)=>{calls.push({name,args});return {data:'attached',error:dbError?{}:null}}})},
  '@/lib/supabase/cookie-options':{authCookieOptions:{},otpEmailCookie:'otp-email',otpNextCookie:'otp-next',referralCaptureCookie:'test-ref'},
  '@/lib/competition/request-body':{readBoundedJson:r=>r.json()},'@/lib/auth/otp-abuse':{consumeOtpAbuseLimit:async()=> 'allowed'},
  '@/lib/auth/post-auth-path':{safePostAuthPath:()=>'/games/flappy-race'},'@/lib/observability/security-event':{createSecurityRequestId:()=> 'id',logSecurityEvent(){}}};
 const src=readFileSync(new URL('../app/api/auth/verify-code/route.ts',import.meta.url),'utf8');
 const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('exports','module','require','process',js)(compiled.exports,compiled,n=>n in imports?imports[n]:assert.fail(n),{env:{NEXT_PUBLIC_SUPABASE_URL:'https://local.invalid',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'public'}});
 return {...compiled.exports,calls};
}
const cap='B'.repeat(43);function request(token='123456'){return new NextRequest('https://play.invalid/api/auth/verify-code',{method:'POST',headers:{'content-type':'application/json',cookie:`otp-email=test%40example.invalid; test-ref=${cap}`},body:JSON.stringify({token})});}
test('verified OTP binds the captured referral to server-verified identity without exposing the capture secret',async()=>{
 const api=load(),response=await api.POST(request());assert.equal(response.status,200);assert.equal(api.calls.length,1);
 assert.deepEqual(api.calls[0],{name:'referral_claim_game_capture',args:{p_player:'11111111-1111-4111-8111-111111111111',p_capture_hash:createHash('sha256').update(cap).digest('hex')}});
 assert.equal(response.cookies.get('test-ref').value,'');assert.ok(!JSON.stringify(api.calls).includes(cap));
});
test('rejected OTP cannot claim a referral, and a referral storage failure cannot break sign-in',async()=>{
 const rejected=load({otpError:true});assert.equal((await rejected.POST(request())).status,400);assert.equal(rejected.calls.length,0);
 const unavailable=load({dbError:true});const response=await unavailable.POST(request());assert.equal(response.status,200);assert.equal(response.cookies.get('test-ref'),undefined);
});
