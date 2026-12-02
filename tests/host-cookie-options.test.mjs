import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

test("production session and OTP cookies use host-only names and secure attributes", () => {
  const source = readFileSync(new URL("../lib/supabase/cookie-options.ts", import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const compiled = { exports: {} };
  new Function("module", "exports", "process", code)(compiled, compiled.exports, { env: { NODE_ENV: "production" } });
  assert.equal(compiled.exports.authCookieOptions.name, "__Host-rtw-auth");
  assert.equal(compiled.exports.authCookieOptions.secure, true);
  assert.equal(compiled.exports.authCookieOptions.path, "/");
  assert.equal(compiled.exports.authCookieOptions.domain, undefined);
  assert.match(compiled.exports.otpEmailCookie, /^__Host-/);
  assert.match(compiled.exports.otpNextCookie, /^__Host-/);
  for (const path of ["../proxy.ts", "../lib/supabase/server.ts", "../lib/supabase/client.ts", "../app/api/auth/verify-code/route.ts", "../app/api/auth/sign-out/route.ts"]) {
    assert.match(readFileSync(new URL(path, import.meta.url), "utf8"), /cookieOptions: authCookieOptions/);
  }
});
