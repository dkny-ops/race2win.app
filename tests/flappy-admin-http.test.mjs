import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";

const require = createRequire(import.meta.url);

test("candidate application independently returns HTTP 404 for anonymous Flappy admin", { timeout: 100000 }, async () => {
  const listener = createServer();
  await new Promise((resolve, reject) => listener.once("error", reject).listen(0, "127.0.0.1", resolve));
  const port = listener.address().port;
  await new Promise((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));

  // Never inherit database, Auth, Vercel or Cloudflare credentials. Synthetic
  // loopback values override dotenv files and cannot contact a real backend.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TEMP|TMP|HOME|USERPROFILE)$/i.test(key)));
  Object.assign(env, { NODE_ENV: "development", NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:1", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "synthetic-public-key", SUPABASE_SERVICE_ROLE_KEY: "" });
  const child = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "-H", "127.0.0.1", "-p", String(port)], { cwd: process.cwd(), env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { output = (output + chunk.toString()).slice(-8000); });
  try {
    let response;
    for (let attempts = 0; attempts < 120; attempts++) {
      if (child.exitCode !== null) throw new Error(`isolated Next server exited (${child.exitCode}): ${output}`);
      try { response = await fetch(`http://127.0.0.1:${port}/admin/prize-review/flappy-race`, { headers: { accept: "text/html" }, signal: AbortSignal.timeout(15000), redirect: "manual" }); break; }
      catch { await delay(250); }
    }
    assert.ok(response, `isolated Next server was unavailable: ${output}`);
    assert.equal(response.status, 404, "application must conceal the admin page without authentication");
    assert.equal(response.headers.get("cf-mitigated"), null, "this test must exercise the application, not Cloudflare");
    assert.doesNotMatch(await response.text(), /ACCIONES DEL PROPIETARIO|GENERAR CÓDIGO/i);
  } finally {
    child.kill();
    await Promise.race([new Promise(resolve => child.once("exit", resolve)), delay(3000)]);
  }
});
