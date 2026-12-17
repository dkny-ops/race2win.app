import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
const require = createRequire(import.meta.url);
function load(path, imports = {}) {
  const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const mod = { exports: {} };
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function("module", "exports", "require", code)(mod, mod.exports, name => imports[name] ?? require(name));
  return mod.exports;
}
const old = load("lib/game/flappy/engine.ts");
const next = load("lib/game/flappy/engine-v2.ts", { "./engine": old });
test("different session seeds produce the exact same fixed course", () => {
  const a = next.initialFlappyV2(1), b = next.initialFlappyV2(98765);
  for (let i = 0; i < 3000; i++) {
    // Keep the fixture alive so it exercises multiple generated obstacles.
    a.y = b.y = 22000; a.vy = b.vy = 0; a.dead = b.dead = false;
    next.stepFlappyV2(a, false); next.stepFlappyV2(b, false);
    assert.deepEqual(a.pipes, b.pipes);
    for (let j = 1; j < a.pipes.length; j++) assert.ok(Math.abs(a.pipes[j].gap - a.pipes[j - 1].gap) <= 3500);
  }
});
test("speed divided by opening increases about 30 percent each minute", () => {
  for (let minute = 0; minute < 9; minute++) {
    const a = next.flappyV2Difficulty(minute * 3600), b = next.flappyV2Difficulty((minute + 1) * 3600);
    assert.ok(Math.abs((b.speed / b.gapHalf) / (a.speed / a.gapHalf) - 1.3) < .006);
    assert.ok(b.speed > a.speed && b.gapHalf < a.gapHalf && b.gapHalf > 1300);
  }
});
test("v2 replay rejects malformed inputs and remains deterministic", () => {
  assert.equal(next.replayFlappyV2(1, [2, 1], 10), null);
  assert.deepEqual(next.replayFlappyV2(1, [], 100), next.replayFlappyV2(999, [], 100));
  assert.throws(() => next.initialFlappyV2(-1));
});
test("the server replay reproduces live movement and collision for v2", () => {
  const state = next.initialFlappyV2(12345), inputs = [];
  while (!state.dead && state.tick < 2000) {
    const target = state.pipes.find(pipe => pipe.x + 5400 > 6900)?.gap ?? 22000;
    const flap = state.y > target + 1500 && state.vy > 0 && state.tick - (inputs.at(-1) ?? -4) >= 4;
    if (flap) inputs.push(state.tick);
    next.stepFlappyV2(state, flap);
  }
  while (!state.dead && state.tick < old.MAX_TICKS) next.stepFlappyV2(state, false);
  assert.ok(state.dead && state.score > 0);
  assert.deepEqual(next.replayFlappyV2(12345, inputs, state.tick), state);
});
