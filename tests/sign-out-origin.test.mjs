import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

test("sign-out rejects sibling, missing and hostile Origins before touching a session", async () => {
  const source = readFileSync(new URL("../app/api/auth/sign-out/route.ts", import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const compiled = { exports: {} };
  const mocks = {
    "next/server": { NextResponse: { json: (_body, init) => ({ status: init.status }) } },
    "@supabase/ssr": { createServerClient: () => assert.fail("must not touch session") },
    "@/lib/observability/security-event": { createSecurityRequestId: () => assert.fail("must reject first") },
  };
  new Function("module", "exports", "require", code)(compiled, compiled.exports, (name) => mocks[name]);
  for (const origin of ["https://www.racetowin.app", "https://evil.example", null]) {
    const request = { url: "https://play.racetowin.app/api/auth/sign-out", headers: new Headers(origin ? { origin } : {}) };
    assert.equal((await compiled.exports.POST(request)).status, 403);
  }
});
