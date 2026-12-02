import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

test("public host removes only legacy authentication cookies without deleting unrelated preferences", () => {
  const source = readFileSync(new URL("../public-home/proxy.ts", import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const compiled = { exports: {} };
  const responses = [];
  const next = { NextResponse: { next: () => { const value = { headers: new Headers() }; responses.push(value); return value; } } };
  new Function("module", "exports", "require", code)(compiled, compiled.exports, () => next);
  compiled.exports.proxy({ url: "https://www.racetowin.app/", method: "GET", headers: new Headers({ cookie: "sb-project-auth-token.0=private; sb-project-auth-token-code-verifier=secret; __Host-rtw-auth=private; language=es" }) });
  const cookies = responses[0].headers.getSetCookie();
  assert.equal(cookies.length, 5);
  assert.ok(cookies.every((value) => value.includes("Max-Age=0") && !value.includes("language")));
  assert.ok(cookies.some((value) => value.includes("Domain=racetowin.app")));
  assert.ok(cookies.filter((value) => value.startsWith("__Host-")).every((value) => !value.includes("Domain=")));
  assert.equal(responses[0].headers.get("cache-control"), "private, no-store");
});
