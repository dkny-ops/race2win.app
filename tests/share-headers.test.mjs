import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';


test('game sharing points to the public home rather than the protected origin', () => {
  const source = readFileSync('components/game/share-game-button.tsx', 'utf8');
  assert.match(source, /https:\/\/www\.racetowin\.app\//);
  assert.doesNotMatch(source, /window\.location\.origin/);
});

test('sharing remains in each game and on home cards', () => {
  for (const game of ['race-to-win','flappy-race','jumping-race']) assert.ok(readFileSync('components/marketing/localized-home.tsx', 'utf8').includes(`<GameCardShareButton game="${game}"`));
  assert.doesNotMatch(readFileSync('components/layout/site-language-settings.tsx', 'utf8'), /ShareGameButton|GameCardShareButton/);
  assert.match(readFileSync('components/game/jumping-race-game.tsx', 'utf8'), /<ShareGameButton game="jumping-race"/);
});

test('in-game and home shares use the protected per-game referral flow', () => {
  const gameButton = readFileSync('components/game/share-game-button.tsx', 'utf8');
  assert.match(gameButton, /\/api\/referrals\/game-code/);
  assert.match(gameButton, /JSON\.stringify\(\{game\}\)/);
  const cards = readFileSync('components/game/game-card-share-button.tsx', 'utf8');
  assert.match(cards, /https:\/\/play\.racetowin\.app/);
  assert.match(cards, /\/share\?game=/);
  assert.match(readFileSync('app/share/page.tsx', 'utf8'), /<ShareGameButton game=\{game\}/);
  assert.doesNotMatch(cards, /referrals\/game-code/);
});

test('mobile sharing invokes Web Share before awaiting any asynchronous work', () => {
  const source = readFileSync('components/game/share-game-button.tsx', 'utf8');
  const handler = source.split('async function share() {')[1].split(' return <span')[0];
  assert.match(handler, /prepared\?\.game === game/);
  assert.match(handler, /if \(navigator\.share\) \{ await navigator\.share/);
  assert.doesNotMatch(handler.split('navigator.share')[0], /\bawait\b/);
  assert.doesNotMatch(handler, /fetch\(/);
});

test('guests can share public Home without receiving a referral code', () => {
  const source = readFileSync('components/game/share-game-button.tsx', 'utf8');
  assert.match(source, /response\.status === 401/);
  assert.match(source, /setPrepared\(\{ game: game!, url: "https:\/\/www\.racetowin\.app\/" \}\)/);
  assert.doesNotMatch(source, /SIGN IN TO SHARE/);
  assert.doesNotMatch(readFileSync('app/share/page.tsx', 'utf8'), /SIGN IN TO SHARE/);
});

test('a successful share or copy returns to Home while cancellation stays on the game', () => {
  const source = readFileSync('components/game/share-game-button.tsx', 'utf8');
  const handler = source.split('async function share() {')[1].split(' return <span')[0];
  assert.match(handler, /await navigator\.share/);
  assert.match(handler, /await navigator\.clipboard\.writeText/);
  assert.match(handler, /window\.location\.assign\([^;]+https:\/\/www\.racetowin\.app\//);
  assert.match(handler, /error\.name\s*===\s*"AbortError"\)\s*return/);
});

test('all three games show the referral message only when free chances are exhausted', () => {
  assert.match(readFileSync('components/game/race-to-win/race-to-win-scene.tsx', 'utf8'), /!guest && opportunities && opportunities\.remaining === 0 && !opportunities\.exempt \? <ShareBonusPrompt/);
  assert.match(readFileSync('components/game/flappy-verified-canvas.tsx', 'utf8'), /availability\.remaining === 0 && !availability\.exempt \? <div id="flappy-share-bonus"><ShareBonusPrompt/);
  assert.match(readFileSync('components/game/referral-chances.tsx', 'utf8'), /chances\.freeRemaining === 0 \? <ShareBonusPrompt/);
  const prompt = readFileSync('components/game/share-bonus-prompt.tsx', 'utf8');
  assert.match(prompt, /verifies their email and completes a valid game/);
  assert.match(prompt, /5 referral rewards per hour/);
});

test('home navigates to compact protected sharing with the origin needed by the navigation guard', () => {
  const cards = readFileSync('components/game/game-card-share-button.tsx', 'utf8');
  assert.match(cards, /href=\{shareUrl\}/);
  assert.match(cards, /referrerPolicy="strict-origin-when-cross-origin"/);
  assert.doesNotMatch(cards, /window\.open|noreferrer|postMessage|credentials\s*:/);
  assert.match(readFileSync('app/share/page.tsx', 'utf8'), /id="share-compact"/);
  assert.match(readFileSync('app/globals.css', 'utf8'), /body:has\(#share-compact\) > \.site-header/);
});
