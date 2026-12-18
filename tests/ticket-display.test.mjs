import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('each game displays the sum of server free and bonus chances without a five-ticket cap', () => {
  const race=readFileSync('components/game/race-to-win/race-to-win-scene.tsx','utf8');
  const flappy=readFileSync('components/game/flappy-verified-canvas.tsx','utf8');
  const jumping=readFileSync('components/game/referral-chances.tsx','utf8');
  assert.match(race,/opportunities\.remaining \+ opportunities\.bonusRemaining/);
  assert.match(flappy,/availability\.remaining \+ \(availability\.bonusRemaining \?\? 0\)/);
  assert.match(jumping,/chances\.freeRemaining \+ chances\.bonusRemaining/);
  const jumpingGame=readFileSync('components/game/jumping-race-game.tsx','utf8');
  assert.match(jumpingGame,/useReferralChances\("jumping-race"/);
  assert.match(jumpingGame,/chances\.freeRemaining \+ chances\.bonusRemaining/);
  assert.match(jumpingGame,/className="rtw-play-count"/);
});
