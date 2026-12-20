import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
const source = readFileSync(new URL("../components/game/admin-security-signals.tsx", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
const loaded = { exports: {} };
new Function("module", "exports", "require", compiled)(loaded, loaded.exports, require);
const render = props => renderToStaticMarkup(React.createElement(loaded.exports.AdminSecuritySignals, props));

test("known and unknown signals are explained without asserting fraud", () => {
  const html = render({ signals: ["high_input_density", "uniform_action_cadence", "<unknown>"] });
  assert.match(html, /Acciones muy frecuentes/);
  assert.match(html, /24 por segundo/);
  assert.match(html, /Ritmo de acciones exactamente uniforme/);
  assert.match(html, /&lt;unknown&gt;/);
  assert.doesNotMatch(html, /<unknown>/);
  assert.match(html, /no demuestran por sí solas/);
});

test("missing, empty and unavailable evidence are not presented as proof of safety", () => {
  assert.match(render({ signals: null }), /no disponibles/);
  assert.match(render({ signals: [] }), /no demuestra que la haya jugado una persona/);
  const unavailable = render({ flags: [], available: false });
  assert.match(unavailable, /No se pudieron cargar las alertas/);
  assert.doesNotMatch(unavailable, /No hay alertas en los registros consultados/);
  assert.match(render({ flags: [] }), /no garantiza ausencia de fraude/);
});

test("recorded alerts show their status and explanation as escaped text", () => {
  const html = render({ flags: [{ severity: "high", status: "open", signal_summary: "<script>alert(1)</script>", created_at: "2026-12-01" }] });
  assert.match(html, /Severidad alta · Abierta/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /2026-12-01/);
});
