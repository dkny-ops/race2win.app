import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

async function policy(enabled) {
  const source = readFileSync(new URL("../public-home/next.config.ts", import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const compiled = { exports: {} };
  new Function("module", "exports", "process", code)(compiled, compiled.exports, { env: { PUBLIC_ADSTERRA_ENABLED: enabled ? "true" : "false" }, cwd: () => "/project/public-home" });
  const rules = await compiled.exports.default.headers();
  return rules[0].headers.find(({ key }) => key === "Content-Security-Policy").value;
}

test("ad capabilities stay scoped to the separately enabled public app", async () => {
  const disabled = await policy(false);
  const enabled = await policy(true);
  assert.doesNotMatch(disabled, /unsafe-eval|bauval\.org/);
  assert.match(enabled, /https:\/\/bauval\.org/);
  assert.match(enabled.match(/img-src[^;]*/)[0], /https:\/\/cdn\.storageimagedisplay\.com/);
  for (const directive of ["script-src", "connect-src", "frame-src"]) {
    assert.doesNotMatch(enabled.split(";").find((value) => value.trim().startsWith(directive)), /storageimagedisplay/);
  }
  for (const csp of [enabled, disabled]) {
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /worker-src 'none'/);
    assert.match(csp, /object-src 'none'/);
  }
  assert.doesNotMatch(readFileSync(new URL("../next.config.ts", import.meta.url), "utf8"), /unsafe-eval|bauval\.org/);
});
