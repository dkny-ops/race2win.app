import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("../components/game/jumping-race-game.tsx", import.meta.url), "utf8");

function setupScenery() {
  const images = new Map();
  class FakeImage {
    set src(path) { images.set(path, this); }
    decode() { return new Promise((resolve, reject) => { this.decoded = resolve; this.decodeFailed = reject; }); }
  }
  const compiled = { exports: {} };
  new Function("exports", "module", "require", "Image", ts.transpileModule(
    source + "\nexport { preloadScenerySprites, scenerySprites };",
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } },
  ).outputText)(compiled.exports, compiled, () => ({}), FakeImage);
  const { preloadScenerySprites, scenerySprites } = compiled.exports;
  let settled = "loading";
  const completion = preloadScenerySprites().then(
    () => { settled = "ready"; },
    () => { settled = "fallback"; },
  );
  return { images, scenerySprites, completion, state: () => settled };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test("initial Jumping Race scenery waits for every approved PNG to decode, not just its load event", async () => {
  const run = setupScenery();
  assert.equal(run.images.size, 5);
  for (const image of run.images.values()) image.onload();
  const delayed = run.images.get("/images/jumping-race/platform-4.png");
  for (const image of run.images.values()) if (image !== delayed) image.decoded();
  await flush();
  assert.equal(run.state(), "loading");
  assert.equal(run.scenerySprites.platform4, null);
  delayed.decoded();
  await run.completion;
  assert.equal(run.state(), "ready");
  assert.equal(run.scenerySprites.platform4, delayed);
});

test("a failed scenery PNG cannot reveal the fallback until all other images have finished", async () => {
  const run = setupScenery();
  const bad = run.images.get("/images/jumping-race/platform-1.png");
  bad.onerror();
  const delayed = run.images.get("/images/jumping-race/platform-4.png");
  for (const image of run.images.values()) if (image !== bad) {
    image.onload();
    if (image !== delayed) image.decoded();
  }
  await flush();
  assert.equal(run.state(), "loading");
  delayed.decoded();
  await run.completion;
  assert.equal(run.state(), "fallback");
  assert.equal(run.scenerySprites.platform1, null);
  assert.equal(run.scenerySprites.platform4, delayed);
});

test("the initial canvas and PLAY share the combined runner and scenery loading gate", () => {
  assert.match(source, /const visualAssetsLoading = runnerAssetState === "loading" \|\| sceneryAssetState === "loading"/);
  assert.match(source, /if \(visualAssetsLoading\) return;\s+const ctx = canvas.current\?\.getContext\("2d"\)/);
  assert.match(source, /disabled=\{starting \|\| visualAssetsLoading\}/);
  assert.match(source, /if \(visualAssetsLoading \|\| starting \|\| adblockChecking\(\)\) return;/);
});
