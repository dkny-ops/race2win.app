// Candidate ruleset. Keep flappy-v1 unchanged so historical replays remain valid.
import { MAX_TICKS, parseFlaps, type FlappyState } from "./engine";

export const FLAPPY_V2_VERSION = "flappy-v2";
export const FIXED_COURSE_SEED = 0x51a7c3e9;
const TICKS_PER_MINUTE = 60 * 60;
const DIFFICULTY_FACTOR = Math.sqrt(1.3);

// The session seed remains validated, but it does not influence the course.
export function initialFlappyV2(sessionSeed: number): FlappyState {
  if (!Number.isInteger(sessionSeed) || sessionSeed < 0 || sessionSeed > 0xffffffff) throw new Error("Invalid seed");
  return { tick: 0, y: 22000, vy: 0, pipes: [], score: 0, dead: false, rng: FIXED_COURSE_SEED };
}

export function flappyV2Difficulty(tick: number) {
  const minute = Math.max(0, Math.min(9, Math.floor(tick / TICKS_PER_MINUTE)));
  const scale = DIFFICULTY_FACTOR ** minute;
  return { speed: Math.round(215 * scale), gapHalf: Math.round(7500 / scale) };
}

export function stepFlappyV2(s: FlappyState, flap: boolean): void {
  if (s.dead || s.tick >= MAX_TICKS) return;
  if (flap) s.vy = -550;
  s.vy += 29;
  s.y += s.vy;
  if (s.tick + 1 > 95 && (!s.pipes.length || s.pipes[s.pipes.length - 1].x < 18500)) {
    s.rng = (Math.imul(s.rng, 1664525) + 1013904223) >>> 0;
    const proposed = 10500 + s.rng % 20501;
    const previous = s.pipes[s.pipes.length - 1]?.gap;
    const gap = previous === undefined ? proposed : Math.max(previous - 3500, Math.min(previous + 3500, proposed));
    s.pipes.push({ x: 36500, gap, passed: false });
  }
  const { speed, gapHalf } = flappyV2Difficulty(s.tick);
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

export function replayFlappyV2(seed: number, inputs: number[], throughTick: number): FlappyState | null {
  if (!parseFlaps(inputs, throughTick)) return null;
  const s = initialFlappyV2(seed);
  let index = 0;
  while (s.tick < throughTick && !s.dead) {
    const flap = inputs[index] === s.tick;
    if (flap) index++;
    stepFlappyV2(s, flap);
  }
  return index === inputs.length ? s : null;
}
