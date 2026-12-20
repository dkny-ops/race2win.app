import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
const { renderToStaticMarkup } = require("react-dom/server");
const React = require("react");
async function render({ enabled = true, consent, legacy = false, mobile = false, country = "", gpc = "" } = {}) {
  const source = readFileSync(new URL("../public-home/app/page.tsx", import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const compiled = { exports: {} };
  const mocks = {
    "./home-cycle": { HomeCycle: () => null },
    "@/components/marketing/localized-home": { LocalizedHome: ({ adSlot }) => React.createElement("main", null, adSlot) },
    "next/headers": {
      cookies: async () => ({ get: () => consent ? { value: consent } : undefined, getAll: () => legacy ? [{ name: "sb-project-auth-token.0" }] : [] }),
      headers: async () => new Headers({ "user-agent": mobile ? "iPhone Mobile" : "Desktop", "x-vercel-ip-country": country, "sec-gpc": gpc }),
    },
  };
  new Function("module", "exports", "require", "process", code)(compiled, compiled.exports, (name) => mocks[name] ?? require(name), { env: { PUBLIC_ADSTERRA_ENABLED: enabled ? "true" : "false" } });
  return renderToStaticMarkup(await compiled.exports.default({ searchParams: Promise.resolve({}) }));
}

test("ad code remains absent without opt-in, while disabled, or before legacy session cleanup", async () => {
  for (const options of [{}, { consent: "no" }, { consent: "yes", enabled: false }, { consent: "yes", legacy: true }]) {
    assert.doesNotMatch(await render(options), /bauval\.org/);
  }
});

test("an opted-in visitor receives the device banner, Social Bar and one original interstitial script", async () => {
  const pc = await render({ consent: "yes" });
  const mobile = await render({ consent: "yes", mobile: true });
  assert.match(pc, /20fdc8466532d667caf530613bd017bb/);
  assert.doesNotMatch(pc, /65b7d9f72d18a20dc7345201dc2ef23e/);
  assert.match(mobile, /65b7d9f72d18a20dc7345201dc2ef23e/);
  assert.doesNotMatch(mobile, /20fdc8466532d667caf530613bd017bb/);
  for (const html of [pc, mobile]) {
    assert.match(html, /ccdda1c9edab615458fc5b1cc4ddadc7/);
    assert.equal((html.match(/ecff075d57bc2443ebe9e8e43a43bc1d/g) ?? []).length, 1);
    assert.match(html, /<script data-cfasync="false" src="https:\/\/bauval\.org\/14\/ecff075d57bc2443ebe9e8e43a43bc1d"><\/script>/);
    assert.doesNotMatch(html, /<iframe/i);
  }
});

test("US automatic ads respect opt-out, GPC and old session cleanup", async () => {
  assert.match(await render({ country: "US" }), /bauval\.org/);
  for (const options of [{ country: "US", consent: "no" }, { country: "US", gpc: "1" }, { country: "US", legacy: true }, { country: "DE" }, { country: "US", enabled: false }]) assert.doesNotMatch(await render(options), /bauval\.org/);
});

 test("mobile US delivery and unknown-region choice are distinguishable without exposing visitor data", async () => {
  assert.match(await render({ mobile: true, country: "US" }), /data-ad-status="mobile-enabled"/);
  const unknown = await render({ mobile: true });
  assert.match(unknown, /data-ad-status="choice-required"/);
  assert.match(unknown, /<details[^>]* open=""/);
  assert.ok(unknown.indexOf("Privacy &amp; Ad Choices") < unknown.indexOf("<main"), "required choice is visible before the page content");
  assert.doesNotMatch(unknown, /bauval\.org/);
  assert.match(await render({ mobile: true, country: "US", gpc: "1" }), /data-ad-status="privacy-opt-out"/);
});
