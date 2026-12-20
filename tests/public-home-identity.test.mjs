import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
const require = createRequire(import.meta.url);
function load(context) {
  const compiled = { exports: {} };
  const source = readFileSync(new URL('../app/api/public-home-identity/route.ts', import.meta.url), 'utf8');
  const imports = { 'next/server': require('next/server'), '@/lib/supabase/server': { getVerifiedUserContext: async () => context } };
  new Function('exports','module','require',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(compiled.exports,compiled,name => imports[name] ?? assert.fail(name));
  return compiled.exports;
}
const request = origin => new Request('https://play.racetowin.app/api/public-home-identity', { headers: origin ? { origin } : {} });
test('home identity allows only the official public origin and returns no account data to other origins', async () => {
  const api=load(null);
  for(const origin of [undefined,'https://attacker.example','https://ads.racetowin.app']) {
    const r=await api.GET(request(origin)); assert.equal(r.status,403); assert.equal(r.headers.get('access-control-allow-origin'),null);
  }
  const r=await api.GET(request('https://www.racetowin.app')); assert.equal(r.status,200); assert.deepEqual(await r.json(),{username:null});
  assert.equal(r.headers.get('access-control-allow-origin'),'https://www.racetowin.app'); assert.equal(r.headers.get('access-control-allow-credentials'),'true');
});
test('home identity exposes only the public username of the verified account', async () => {
  const context={ userId:'verified-user', supabase:{ from:table=>{ assert.equal(table,'profiles');return { select:columns=>{assert.equal(columns,'username');return {eq:(key,id)=>{assert.equal(key,'user_id');assert.equal(id,'verified-user');return {maybeSingle:async()=>({data:{username:'Player',email:'private@example.test'},error:null})}}}}}}}};
  const r=await load(context).GET(request('https://www.racetowin.app')); assert.deepEqual(await r.json(),{username:'Player'}); assert.match(r.headers.get('cache-control'),/no-store/);
});
test('Home does not show SIGN IN before identity has been checked on desktop or mobile', () => {
  const source = readFileSync(new URL('../components/layout/home-identity.tsx', import.meta.url), 'utf8');
  const compiled = { exports: {} };
  const mocks = { '@/components/game/referral-sign-in-link': { ReferralSignInLink: () => 'SIGN IN' } };
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  new Function('exports','module','require',js)(compiled.exports, compiled, name => mocks[name] ?? require(name));
  const React = require('react');
  const { renderToString } = require('react-dom/server');
  for (const mobile of [false,true]) assert.doesNotMatch(renderToString(React.createElement(compiled.exports.HomeIdentity,{mobile})), /SIGN IN/);
});
