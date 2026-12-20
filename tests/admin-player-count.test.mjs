import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { createRequire } from "node:module";

const source = readFileSync(new URL("../lib/statistics/signed-in-players.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const compiledModule = { exports: {} };
new Function("module", "exports", "require", code)(compiledModule, compiledModule.exports, () => ({}));
const { listSignedInPlayers } = compiledModule.exports;
const player = id => ({ id, email: `${id}@example.test`, email_confirmed_at: "2026-01-01", last_sign_in_at: "2026-01-02" });
const api = fn => ({ auth: { admin: { listUsers: fn } } });

test("counts unique verified signed-in players while excluding owner and noneligible accounts", async () => {
  const users = [player("one"), player("one"), player("owner"), { ...player("two"), email_confirmed_at: null }, { ...player("three"), last_sign_in_at: null }, { ...player("four"), is_anonymous: true }, { ...player("five"), deleted_at: "2026-01-03" }];
  assert.deepEqual(await listSignedInPlayers(api(async () => ({ data: { users }, error: null })), "owner"), [{ id: "one", email: "one@example.test" }]);
});

test("reads all pages and fails rather than returning partial results on errors", async () => {
  const first = Array.from({ length: 1000 }, (_, i) => player(String(i)));
  assert.equal((await listSignedInPlayers(api(async ({ page }) => ({ data: { users: page === 1 ? first : [player("1000")] }, error: null })), "owner")).length, 1001);
  await assert.rejects(listSignedInPlayers(api(async ({ page }) => page === 1 ? { data: { users: first }, error: null } : { data: null, error: new Error("unavailable") }), "owner"));
});

test("statistics page refuses unauthorized callers before accessing Auth user data", async () => {
  const pageSource = readFileSync(new URL("../app/admin/statistics/page.tsx", import.meta.url), "utf8");
  const js = ts.transpileModule(pageSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const compiled = { exports: {} };
  const nativeRequire = createRequire(import.meta.url);
  let countCalled = false;
  const mocks = {
    "next/navigation": { notFound: () => { throw new Error("NOT_FOUND"); } },
    "next/link": { default: () => null },
    "@/lib/security/prize-admin": { getAuthorizedPrizeAdmin: async () => null },
    "@/lib/statistics/signed-in-players": { listSignedInPlayers: async () => { countCalled = true; return []; } },
  };
  new Function("module", "exports", "require", js)(compiled, compiled.exports, name => mocks[name] ?? nativeRequire(name));
  await assert.rejects(compiled.exports.default(), /NOT_FOUND/);
  assert.equal(countCalled, false);
});

test("authorized page shows emails as escaped text without rendering extra Auth fields", async () => {
  const pageSource = readFileSync(new URL("../app/admin/statistics/page.tsx", import.meta.url), "utf8");
  const js = ts.transpileModule(pageSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const compiled = { exports: {} };
  const nativeRequire = createRequire(import.meta.url);
  const mocks = {
    "next/navigation": { notFound: () => { throw new Error("NOT_FOUND"); } },
    "next/link": { __esModule: true, default: ({ children }) => children },
    "@/lib/security/prize-admin": { getAuthorizedPrizeAdmin: async () => ({ admin: {}, context: { userId: "owner" } }) },
    "@/lib/statistics/signed-in-players": { listSignedInPlayers: async () => [{ id: "player-identity", email: '<script>alert(1)</script>@example.test', secret: "SECRET" }] },
  };
  new Function("module", "exports", "require", js)(compiled, compiled.exports, name => mocks[name] ?? nativeRequire(name));
  const html = nativeRequire("react-dom/server").renderToStaticMarkup(await compiled.exports.default());
  assert.match(html, /VIEW PLAYER EMAILS/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>|SECRET|player-identity/);
});
