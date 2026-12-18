// New course version; existing v1 and v2 replays remain unchanged.
import { MAX_TICKS, parseFlaps, type FlappyState } from "./engine";

export const FLAPPY_V4_VERSION = "flappy-v4";
const TICKS_PER_MINUTE = 60 * 60;
const DIFFICULTY_FACTOR = Math.sqrt(1.3);

// The session seed remains validated, but it does not influence the course.
export function initialFlappyV4(sessionSeed: number): FlappyState {
  if (!Number.isInteger(sessionSeed) || sessionSeed < 0 || sessionSeed > 0xffffffff) throw new Error("Invalid seed");
  return { tick: 0, y: 22000, vy: 0, pipes: [], score: 0, dead: false, rng: 0 };
}

export function flappyV4Difficulty(tick: number) {
  const minute = Math.max(0, Math.min(9, Math.floor(tick / TICKS_PER_MINUTE)));
  const scale = DIFFICULTY_FACTOR ** minute;
  return { speed: Math.round(215 * scale), gapHalf: Math.round(7500 / scale) };
}

export function stepFlappyV4(s: FlappyState, flap: boolean): void {
  if (s.dead || s.tick >= MAX_TICKS) return;
  if (flap) s.vy = -550;
  s.vy += 29;
  s.y += s.vy;
  // A longer approach to the low obstacle gives the player time to descend.
  const dramaticDrop = s.rng % 10 === 9;
  const spawnThreshold = dramaticDrop ? 6500 : 18500;
  if (s.tick + 1 > 95 && (!s.pipes.length || s.pipes[s.pipes.length - 1].x < spawnThreshold)) {
    const phase = s.rng++ % 12;
    const base = phase < 6 ? 11000 + phase * 3500 : 28500 - (phase - 6) * 3500;
    const previous = s.pipes[s.pipes.length - 1]?.gap;
    const sequence = (s.rng - 1) % 10;
    const proposed = sequence >= 4 && sequence <= 8 ? 25000 - (sequence - 4) * 3500 : base;
    const gap = sequence === 9 ? 28500 : previous === undefined ? proposed : Math.max(previous - 3500, Math.min(previous + 3500, proposed));
    s.pipes.push({ x: 36500, gap, passed: false });
  }
  const { speed, gapHalf } = flappyV4Difficulty(s.tick);
  for (const p of s.pipes) {
    p.x -= speed;
    if (!p.passed && p.x + 5400 < 8200) { p.passed = true; s.score++; }
    if (9500 > p.x && 6900 < p.x + 5400 && (s.y - 1300 < p.gap - gapHalf || s.y + 1300 > p.gap + gapHalf)) s.dead = true;
  }
  let retained = 0;
  for (const pipe of s.pipes) if (pipe.x > -5400) s.pipes[retained++] = pipe;
  s.pipes.length = retained;
  if (s.y < 1300 || s.y > 44400) s.dead = true;
  s.tick++;
}

export function replayFlappyV4(seed: number, inputs: number[], throughTick: number): FlappyState | null {
  if (!parseFlaps(inputs, throughTick)) return null;
  const s = initialFlappyV4(seed);
  let index = 0;
  while (s.tick < throughTick && !s.dead) {
    const flap = inputs[index] === s.tick;
    if (flap) index++;
    stepFlappyV4(s, flap);
  }
  return index === inputs.length ? s : null;
}
