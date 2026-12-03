import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

function load(path, env, modules = {}) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const compiled = { exports: {} };
  new Function("module", "exports", "require", "process", code)(compiled, compiled.exports, (name) => modules[name] ?? {}, { env, cwd: () => "/project/public-home" });
  return compiled.exports;
}

test("experimental game denies administrative routes, official APIs and any configured production auth", async () => {
  class Response { constructor(_body, options) { this.status = options.status; } static next() { return { status: 200 }; } }
  const env = { VERCEL_ENV: "preview", RTW_EXPERIMENT_PARENT_ORIGIN: "https://shell.vercel.app" };
  const modules = { "next/server": { NextResponse: Response } };
  const run = (e, path, method = "GET") => load("../proxy.ts", e, modules).proxy({ url: `https://game.vercel.app${path}`, method });
  for (const path of ["/admin", "/sign-in", "/profile", "/api/flappy-race/sessions/start"]) assert.equal((await run(env, path)).status, 404);
  assert.equal((await run(env, "/experiment/practice/flappy-race", "POST")).status, 403);
  assert.equal((await run(env, "/experiment/practice/flappy-race")).status, 200);
  assert.equal((await run({ ...env, NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid" }, "/experiment/practice/flappy-race")).status, 503);
});

test("advertising parent permits framing only the exact experimental game origin", async () => {
  for (const enabled of ["true", "false"]) {
    const { default: config } = load("../public-home/next.config.ts", { VERCEL_ENV: "preview", RTW_EXPERIMENT_GAME_ORIGIN: "https://game.vercel.app", RTW_EXPERIMENT_MONETAG_ENABLED: enabled });
    const headers = (await config.headers())[0].headers;
    const csp = headers.find(({ key }) => key === "Content-Security-Policy").value;
    assert.match(csp, /frame-src https:\/\/game\.vercel\.app(?:;|$)/);
    assert.doesNotMatch(csp, /frame-src https:;/);
  }
});

test("practice frame cannot contact Supabase or embed external frames", async () => {
  const { default: config } = load("../next.config.ts", { VERCEL_ENV: "preview", RTW_EXPERIMENT_PARENT_ORIGIN: "https://shell.vercel.app" });
  const rules = await config.headers();
  const frame = rules.find(({ source }) => source.includes(":game"));
  const csp = frame.headers.find(({ key }) => key === "Content-Security-Policy").value;
  assert.match(csp, /connect-src 'self';/);
  assert.match(csp, /frame-src 'none';/);
  assert.doesNotMatch(csp, /supabase\.co/);
  assert.ok(!frame.headers.some(({ key }) => key === "X-Frame-Options"));
});
