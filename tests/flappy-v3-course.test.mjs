import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
function load(path, imports = {}) {
  const mod = { exports: {} };
  const code = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  new Function("module", "exports", "require", code)(mod, mod.exports, name => imports[name]);
  return mod.exports;
}
const old = load("lib/game/flappy/engine.ts");
const v3 = load("lib/game/flappy/engine-v3.ts", { "./engine": old });
test("fixed course goes above and below the center with bounded changes", () => {
  const a = v3.initialFlappyV3(1), b = v3.initialFlappyV3(2), gaps = [];
  for (let i = 0; i < 4000; i++) {
    a.y = b.y = 22000; a.vy = b.vy = 0; a.dead = b.dead = false;
    const oldCount = a.rng;
    v3.stepFlappyV3(a, false); v3.stepFlappyV3(b, false);
    assert.deepEqual(a.pipes, b.pipes);
    if (a.rng !== oldCount) gaps.push(a.pipes.at(-1).gap);
  }
  assert.ok(gaps.some(gap => gap < 15800));
  assert.ok(gaps.some(gap => gap > 28200));
  assert.ok(gaps.every((gap, index) => index === 0 || Math.abs(gap - gaps[index - 1]) <= 3500));
});
