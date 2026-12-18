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
const v1 = load("lib/game/flappy/engine.ts");
const v4 = load("lib/game/flappy/engine-v4.ts", { "./engine": v1 });
test("fixed course repeats a high-to-low combination every ten obstacles", () => {
 const a = v4.initialFlappyV4(1), b = v4.initialFlappyV4(999), gaps = [];
 for (let i = 0; i < 12000; i++) {
   a.y = b.y = 22000; a.vy = b.vy = 0; a.dead = b.dead = false;
   const count = a.rng;
   v4.stepFlappyV4(a, false); v4.stepFlappyV4(b, false);
   assert.deepEqual(a.pipes, b.pipes);
   if (a.rng !== count) gaps.push(a.pipes.at(-1).gap);
 }
 assert.ok(gaps.length >= 30);
 for (let i = 8; i + 1 < gaps.length; i += 10) {
   assert.equal(gaps[i], 11000);
   assert.equal(gaps[i + 1], 28500);
 }
});
