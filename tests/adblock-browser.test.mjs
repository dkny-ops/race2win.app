import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(path, overrides = {}) {
  const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
  const loaded = { exports: {} };
  new Function("module", "exports", "require", js)(loaded, loaded.exports, name => overrides[name] ?? require(name));
  return loaded.exports;
}
const evidence = load("lib/security/adblock-evidence.ts");
const { inspectAdblock } = load("components/game/adblock-gate.tsx", { "@/lib/security/adblock-evidence": evidence });

test("browser probes need consent, successful control and both network and cosmetic evidence", async () => {
  const saved = { fetch: globalThis.fetch, navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"), window: globalThis.window, document: globalThis.document };
  let hidden = false, blocked = false, control = true, privacy = "allowed", calls = [];
  const bait = { className: "", style: {}, setAttribute() {}, remove() {}, get offsetHeight() { return hidden ? 0 : 10; }, offsetWidth: 10 };
  try {
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });
    globalThis.window = { setTimeout, clearTimeout, getComputedStyle: () => ({ display: "block", visibility: "visible" }) };
    globalThis.document = { createElement: () => bait, body: { appendChild() {} } };
    globalThis.fetch = async url => {
      calls.push(url);
      if (url.includes("ad-preference")) return Response.json({ privacy });
      if (url.includes("ad-control")) return new Response("control", { status: control ? 200 : 503 });
      if (blocked) throw new TypeError("blocked");
      return new Response("probe");
    };
    assert.equal(await inspectAdblock(), false);
    hidden = true; blocked = true;
    assert.equal(await inspectAdblock(), true);
    control = false;
    assert.equal(await inspectAdblock(), false);
    control = true; privacy = "opted-out"; calls = [];
    assert.equal(await inspectAdblock(), false);
    assert.equal(calls.length, 1);
    privacy = "unknown"; calls = [];
    assert.equal(await inspectAdblock(), false);
    assert.equal(calls.length, 1);
  } finally {
    globalThis.fetch = saved.fetch; globalThis.window = saved.window; globalThis.document = saved.document;
    if (saved.navigator) Object.defineProperty(globalThis, "navigator", saved.navigator); else delete globalThis.navigator;
  }
});

test("preference endpoint allows only the protected origin and exposes only privacy state", async () => {
  const { GET } = load("public-home/app/api/ad-preference/route.ts");
  const { NextRequest } = require("next/server");
  const prior = process.env.PUBLIC_ADSTERRA_ENABLED;
  process.env.PUBLIC_ADSTERRA_ENABLED = "true";
  try {
    const origin = process.env.NODE_ENV === "development" ? "http://localhost:3000" : "https://play.racetowin.app";
    const request = (headers) => new NextRequest("https://www.racetowin.app/api/ad-preference", { headers });
    assert.equal(GET(request({ origin: "https://evil.example" })).status, 403);
    let res = GET(request({ origin, cookie: "__Host-rtw-ad-consent=yes" }));
    assert.deepEqual(await res.json(), { privacy: "allowed" });
    assert.equal(res.headers.get("access-control-allow-origin"), origin);
    res = GET(request({ origin, cookie: "__Host-rtw-ad-consent=yes", "sec-gpc": "1" }));
    assert.deepEqual(await res.json(), { privacy: "opted-out" });
    res = GET(request({ origin, cookie: "__Host-rtw-ad-consent=yes; sb-old-auth-token=old" }));
    assert.deepEqual(await res.json(), { privacy: "unknown" });
    res = GET(request({ origin }));
    assert.deepEqual(await res.json(), { privacy: "unknown" });
  } finally { if (prior === undefined) delete process.env.PUBLIC_ADSTERRA_ENABLED; else process.env.PUBLIC_ADSTERRA_ENABLED = prior; }
});
