import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Race To Win does not schedule a return when finalization fails', () => {
  const source=readFileSync('components/game/race-to-win/race-to-win-scene.tsx','utf8');
  const finalize=source.split('const finalizeOfficialRun = useCallback(async () => {')[1].split('const handleHumanCheckTimeout')[0];
  assert.match(finalize,/setState\("crashed"\); scheduleGameOverReturn\(completedCount\)/);
  assert.doesNotMatch(finalize.split('} catch (error) {')[1],/scheduleGameOverReturn\(\)/);
});

test('Flappy keeps a rejected result visible until the player acts', () => {
  const source=readFileSync('components/game/flappy-verified-canvas.tsx','utf8');
  assert.match(source,/if \(status !== "over"\) return;\s*const completedCount[^\n]+\n\s*const timer = window\.setTimeout/);
});
