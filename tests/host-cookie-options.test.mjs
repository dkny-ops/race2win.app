import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

test("production session and OTP cookies use host-only names and secure attributes", () => {
  const source = readFileSync(new URL("../lib/supabase/cookie-options.ts", import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function("module", "exports", "process", code)(module, module.exports, { env: { NODE_ENV: "production" } });
  assert.equal(module.exports.authCookieOptions.name, "__Host-rtw-auth");
  assert.equal(module.exports.authCookieOptions.secure, true);
  assert.equal(module.exports.authCookieOptions.path, "/");
  assert.equal(module.exports.authCookieOptions.domain, undefined);
  assert.match(module.exports.otpEmailCookie, /^__Host-/);
  assert.match(module.exports.otpNextCookie, /^__Host-/);
  for (const path of ["../proxy.ts", "../lib/supabase/server.ts", "../lib/supabase/client.ts", "../app/api/auth/verify-code/route.ts", "../app/api/auth/sign-out/route.ts"]) {
    assert.match(readFileSync(new URL(path, import.meta.url), "utf8"), /cookieOptions: authCookieOptions/);
  }
});
