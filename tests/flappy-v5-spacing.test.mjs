import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
function load(path, imports = {}) {
 const mod = { exports: {} };
 const js = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
 new Function("module", "exports", "require", js)(mod, mod.exports, name => imports[name]);
 return mod.exports;
}
const base = load("lib/game/flappy/engine.ts");
const v3 = load("lib/game/flappy/engine-v3.ts", { "./engine": base });
const v5 = load("lib/game/flappy/engine-v5.ts", { "./engine": base });
test("obstacles retain original horizontal timing while the tenth gap drops", () => {
 const a = v3.initialFlappyV3(1), b = v5.initialFlappyV5(2), gaps = [];
 for (let i = 0; i < 12000; i++) {
  a.y = b.y = 22000; a.vy = b.vy = 0; a.dead = b.dead = false;
  const count = b.rng;
  v3.stepFlappyV3(a, false); v5.stepFlappyV5(b, false);
  assert.deepEqual(a.pipes.map(p => p.x), b.pipes.map(p => p.x));
  if (b.rng !== count) gaps.push(b.pipes.at(-1).gap);
 }
 assert.ok(gaps.length >= 30);
 for (let i = 8; i + 1 < gaps.length; i += 10) { assert.equal(gaps[i], 11000); assert.equal(gaps[i + 1], 28500); }
});
