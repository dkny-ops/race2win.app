import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

function loadProxy() {
  const source = readFileSync(new URL("../proxy.ts", import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const compiled = { exports: {} };
  const mocks = {
    "next/server": { NextResponse: { json: (_body, init) => ({ status: init.status }), next: () => ({ status: 200 }) } },
    "@supabase/ssr": { createServerClient: () => assert.fail("rejected request reached authentication") },
  };
  new Function("module", "exports", "require", "process", code)(compiled, compiled.exports, (name) => mocks[name], { env: {} });
  return compiled.exports.proxy;
}

test("sibling, missing and hostile Origins cannot mutate protected APIs", async () => {
  const proxy = loadProxy();
  for (const method of ["POST", "PATCH", "PUT", "DELETE"]) {
    for (const origin of ["https://www.racetowin.app", "https://evil.example", null]) {
      const request = { url: "https://play.racetowin.app/api/profile", method, headers: new Headers(origin ? { origin } : {}) };
      assert.equal((await proxy(request)).status, 403);
    }
    assert.equal((await proxy({ url: "https://play.racetowin.app/api/profile", method, headers: new Headers({ origin: "https://play.racetowin.app" }) })).status, 200);
  }
  assert.equal((await proxy({ url: "https://play.racetowin.app/api/leaderboard", method: "GET", headers: new Headers() })).status, 200);
});

test("duplicate session cookie names fail closed before authentication", async () => {
  const proxy = loadProxy();
  for (const cookie of ["sb-project-auth-token=legitimate; sb-project-auth-token=forged", "sb-project-auth-token.0=a; sb-project-auth-token.0=b", "rtw_otp_email=a; rtw_otp_email=b", "__Host-rtw-auth.0=a; __Host-rtw-auth.0=b", "__Host-rtw-otp-email=a; __Host-rtw-otp-email=b"]) {
    assert.equal((await proxy({ url: "https://play.racetowin.app/profile", method: "GET", headers: new Headers({ cookie }) })).status, 400);
  }
  assert.equal((await proxy({ url: "https://play.racetowin.app/profile", method: "GET", headers: new Headers({ cookie: "sb-project-auth-token.0=a; sb-project-auth-token.1=b" }) })).status, 200);
});
