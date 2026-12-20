import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("../lib/game/jumping-race/music.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const loaded = { exports: {} };
new Function("module", "exports", js)(loaded, loaded.exports);
const { primeJumpingMusic, revealJumpingMusic } = loaded.exports;

test("one gesture primes silently, remains playing through countdown and unmutes at GO", async () => {
  let calls = 0;
  const audio = { muted: false, volume: 1, currentTime: 20, paused: true, play() { calls++; this.paused = false; return Promise.resolve(); } };
  primeJumpingMusic(audio, true);
  assert.equal(calls, 1); assert.equal(audio.muted, true); assert.equal(audio.volume, 0); assert.equal(audio.currentTime, 0);
  await Promise.resolve();
  revealJumpingMusic(audio, true);
  assert.equal(audio.muted, false); assert.equal(calls, 1);
});

test("mute preferences, pending playback and replay do not create duplicate play calls", async () => {
  let calls = 0, resolve;
  const audio = { muted: false, volume: 1, currentTime: 2, paused: true, play() { calls++; return new Promise(done => { resolve = done; }); } };
  primeJumpingMusic(audio, false); revealJumpingMusic(audio, false);
  assert.equal(calls, 0); assert.equal(audio.muted, true);
  primeJumpingMusic(audio, true); revealJumpingMusic(audio, true);
  assert.equal(calls, 1);
  resolve(); await new Promise(done => setTimeout(done, 0));
  primeJumpingMusic(audio, true);
  assert.equal(calls, 2); assert.equal(audio.currentTime, 0);
  resolve();
});
