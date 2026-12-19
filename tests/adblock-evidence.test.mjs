import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("../lib/security/adblock-evidence.ts", import.meta.url), "utf8");
const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const mod = { exports: {} };
new Function("module", "exports", output)(mod, mod.exports);
const { assessAdblockEvidence } = mod.exports;
const baseline = { privacy: "allowed", online: true, controlResource: "loaded", baitResource: "loaded", baitElement: "visible" };

test("requires independent corroborating signals and a working control", () => {
  assert.equal(assessAdblockEvidence(baseline), "clear");
  assert.equal(assessAdblockEvidence({ ...baseline, baitResource: "blocked", baitElement: "hidden" }), "suspected");
  for (const change of [{ baitResource: "blocked" }, { baitElement: "hidden" }, { baitResource: "failed", baitElement: "hidden" }, { baitResource: "unknown", baitElement: "hidden" }, { online: false, baitResource: "blocked", baitElement: "hidden" }, { controlResource: "failed", baitResource: "blocked", baitElement: "hidden" }]) {
    assert.equal(assessAdblockEvidence({ ...baseline, ...change }), "inconclusive");
  }
});

test("honours privacy choices and treats missing consent as unknown", () => {
  const blocked = { ...baseline, baitResource: "blocked", baitElement: "hidden" };
  assert.equal(assessAdblockEvidence({ ...blocked, privacy: "opted-out" }), "privacy");
  assert.equal(assessAdblockEvidence({ ...blocked, privacy: "unknown" }), "inconclusive");
});
