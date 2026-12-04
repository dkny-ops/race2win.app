import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

test("public navigation redirects only safe requests and never forwards private API mutations", () => {
  const source = readFileSync(new URL("../public-home/proxy.ts", import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const compiled = { exports: {} };
  class Response {
    constructor(_body, options) { this.status = options.status; this.headers = new Headers(options.headers); }
    static next() { return { kind: "next", headers: new Headers() }; }
    static redirect(url) { return { kind: "redirect", url: url.toString(), headers: new Headers() }; }
  }
  new Function("module", "exports", "require", code)(compiled, compiled.exports, () => ({ NextResponse: Response }));
  const request = (path, method, headers = {}) => compiled.exports.proxy({ url: `https://www.racetowin.app${path}`, method, headers: new Headers(headers) });
  for (const path of ["/games/flappy-race?x=1", "/games/race-to-win", "/games/jumping-race", "/play"]) {
    assert.equal(request(path, "GET").url, "https://www.racetowin.app/");
  }
  for (const path of ["/rules", "/legal/terms", "/settings", "/share", "/profile", "/unknown-page"]) {
    assert.equal(request(path, "GET").url, "https://www.racetowin.app/");
  }
  assert.equal(request("/rules", "GET", { referer: "https://www.racetowin.app/" }).url, "https://play.racetowin.app/rules");
  assert.equal(request("/sign-in", "POST").status, 405);
  assert.equal(request("/api/profile", "POST").status, 405);
  assert.equal(request("/api/ad-consent", "POST").kind, "next");
  assert.equal(request("/api/private", "GET").kind, "next");
});
