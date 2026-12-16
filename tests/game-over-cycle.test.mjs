import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url);
function load() {
  const compiled={exports:{}};
  const source=readFileSync('lib/game/game-over-cycle.ts','utf8');
  new Function('exports','module','require',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(compiled.exports,compiled,require);
  return compiled.exports;
}
test('completed sessions share one cycle across games, reloads, duplicates and a Home visit', () => {
  const store=new Map(); globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
  globalThis.document={cookie:'rtw_navigation_cycle=11111111-1111-4111-8111-111111111111'};
  const a=load();
  assert.equal(a.recordCompletedRun('race-to-win','session-one'),1);
  assert.equal(load().recordCompletedRun('race-to-win','session-one'),1);
  assert.equal(a.recordCompletedRun('flappy-race','session-two'),2);
  assert.equal(a.recordCompletedRun('jumping-race','session-three'),3);
  assert.equal(a.recordCompletedRun('race-to-win','session-four'),4);
  document.cookie='rtw_navigation_cycle=22222222-2222-4222-8222-222222222222';
  assert.equal(a.recordCompletedRun('jumping-race','new-cycle'),1);
  delete globalThis.localStorage; delete globalThis.document;
});
test('ambiguous or unavailable navigation state cannot force a Home redirect', () => {
  globalThis.document={cookie:'rtw_navigation_cycle=11111111-1111-4111-8111-111111111111; rtw_navigation_cycle=22222222-2222-4222-8222-222222222222'};
  assert.equal(load().recordCompletedRun('race-to-win','run'),null);
  delete globalThis.document;
});
