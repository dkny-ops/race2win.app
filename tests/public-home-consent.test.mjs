import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
const source = readFileSync(new URL("../public-home/app/api/ad-consent/route.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const compiled = { exports: {} };
new Function("module", "exports", "require", code)(compiled, compiled.exports, require);

function request(origin, choice) {
  return new Request("https://www.racetowin.app/api/ad-consent", { method: "POST", headers: { origin, "content-type": "application/x-www-form-urlencoded" }, body: `choice=${choice}` });
}

test("advertising consent is same-origin and stores an explicit host-only choice", async () => {
  assert.equal((await compiled.exports.POST(request("https://play.racetowin.app", "yes"))).status, 403);
  assert.equal((await compiled.exports.POST(request("https://www.racetowin.app", "invalid"))).status, 400);
  for (const choice of ["yes", "no"]) {
    const response = await compiled.exports.POST(request("https://www.racetowin.app", choice));
    assert.equal(response.status, 303);
    const cookie = response.headers.get("set-cookie");
    assert.match(cookie, new RegExp(`__Host-rtw-ad-consent=${choice}`));
    assert.match(cookie, /Secure/i);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /Path=\//i);
    assert.doesNotMatch(cookie, /Domain=/i);
  }
});
