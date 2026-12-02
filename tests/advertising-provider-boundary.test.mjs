import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (file) => readFileSync(path.join(root, file), "utf8");

test("the protected application never embeds or executes third-party advertising", () => {
  const protectedFiles = [
    "app/layout.tsx",
    "app/games/race-to-win/page.tsx",
    "app/games/jumping-race/page.tsx",
    "components/marketing/localized-home.tsx",
    "components/marketing/faq-list.tsx",
    "components/game/flappy-race-page.tsx",
    "components/game/flappy-verified-canvas.tsx",
    "components/game/jumping-race-game.tsx",
    "components/game/race-to-win/race-to-win-scene.tsx",
  ];
  const protectedSource = protectedFiles.map(read).join("\n");

  assert.doesNotMatch(protectedSource, /ads\.racetowin\.app|bauval\.org|cloudpiko\.com|quge5\.com|nap5k\.com/i);
  assert.doesNotMatch(protectedSource, /Adsterra|Monetag|GameSocialBar/);
  for (const component of [
    "components/marketing/adsterra-home-ads.tsx",
    "components/marketing/adsterra-game-banners.tsx",
    "components/marketing/adsterra-social-bar.tsx",
    "components/marketing/adsterra-vertical-home-ads.tsx",
    "components/marketing/adsterra-public-page-ads.tsx",
    "components/marketing/game-social-bar.tsx",
    "components/marketing/monetag-public-page-ad.tsx",
  ]) assert.equal(existsSync(path.join(root, component)), false, `${component} must stay outside the protected app`);
});

test("main CSP cannot frame the ad origin or enable eval", () => {
  const config = read("next.config.ts");
  assert.doesNotMatch(config, /ads\.racetowin\.app|unsafe-eval/);
  assert.match(config, /frame-src https:\/\/challenges\.cloudflare\.com/);
  const footer = read("components/layout/site-footer.tsx");
  assert.match(footer, /<a href="https:\/\/ads\.racetowin\.app\/">RACE GUIDE<\/a>/);
});
