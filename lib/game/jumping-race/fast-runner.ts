import { PLAYER_HEIGHT, type JumpingRaceState } from "./engine";

const TILE = 128;
const DISPLAY = 94 * 1.8;
type TrailPoint = { x: number; y: number; time: number };
type RunnerEffects = { facing: -1 | 1; trail: TrailPoint[]; lastSample: number; lastLanding: number; landing: TrailPoint | null };
const effects = new WeakMap<JumpingRaceState, RunnerEffects>();
let atlas: HTMLImageElement | null = null;
let pending: Promise<void> | null = null;

export function loadFastRunner(): Promise<void> {
  pending ??= new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => { atlas = image; resolve(); };
    image.onerror = () => { pending = null; reject(new Error("Fast runner art could not load")); };
    image.src = "/images/jumping-race/fast-runner.webp";
  });
  return pending;
}

export function drawFastLandingShake(ctx: CanvasRenderingContext2D, state: JumpingRaceState, reduced: boolean): void {
  if (!state.fast || reduced) return;
  const age = state.time - state.fast.landedAt;
  if (age < 0.13) {
    const decay = 1 - age / 0.13;
    ctx.translate(Math.sin(age * 175) * 2.4 * decay, Math.cos(age * 154) * 1.6 * decay);
  }
}

export function drawFastRunner(ctx: CanvasRenderingContext2D, state: JumpingRaceState, x: number, y: number, reduced: boolean): boolean {
  const fast = state.fast;
  if (!fast || !atlas) return false;

  let visual = effects.get(state);
  if (!visual) {
    visual = { facing: 1, trail: [], lastSample: -Infinity, lastLanding: -Infinity, landing: null };
    effects.set(state, visual);
  }
  const direction = state.telemetry.previousDirection;
  if (direction !== 0) visual.facing = direction;
  const center = x + 17;
  const feet = y + PLAYER_HEIGHT;
  const landingAge = state.time - fast.landedAt;
  const jumpAge = state.time - fast.jumpedAt;
  const airborne = !fast.grounded;

  if (state.started && !state.over && !reduced) {
    if (fast.landedAt > visual.lastLanding) {
      visual.lastLanding = fast.landedAt;
      visual.landing = { x: state.player.x + 17, y: feet, time: fast.landedAt };
    }
    if (state.time - visual.lastSample >= 0.025) {
      if (airborne || direction !== 0) visual.trail.push({ x: state.player.x + 17, y: feet - DISPLAY * 0.32, time: state.time });
      visual.lastSample = state.time;
    }
    while (visual.trail.length && state.time - visual.trail[0]!.time > 0.24) visual.trail.shift();
    for (const point of visual.trail) {
      const age = state.time - point.time;
      const alpha = Math.max(0, 1 - age / 0.24);
      const behind = point.x - state.camera - visual.facing * (12 + age * 78);
      ctx.fillStyle = "rgba(6,123,255," + alpha * (airborne ? 0.23 : 0.12) + ")";
      ctx.beginPath();
      ctx.ellipse(behind, point.y, 12 + age * 24, 9 + age * 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(21,218,255," + alpha * (airborne ? 0.74 : 0.48) + ")";
      ctx.fillRect(behind - 5, point.y + Math.sin(point.time * 61) * 8, 11 + age * 25, 1.6);
      ctx.fillRect(behind - visual.facing * 13, point.y + Math.cos(point.time * 42) * 14, 2.2, 2.2);
    }
    if (visual.landing && landingAge < 0.34) {
      const flashX = visual.landing.x - state.camera;
      const flashY = visual.landing.y;
      const alpha = 1 - landingAge / 0.34;
      ctx.fillStyle = "rgba(23,195,255," + alpha * 0.75 + ")";
      ctx.beginPath();
      ctx.ellipse(flashX, flashY, 12 + landingAge * 67, 2 + 2 * alpha, 0, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 9; i++) {
        const speed = 35 + (i % 5) * 16;
        const dustX = flashX + (i % 2 ? -1 : 1) * (4 + landingAge * speed);
        const dustY = flashY - Math.max(0, landingAge * (34 + i * 6) - landingAge * landingAge * 155);
        ctx.fillStyle = "rgba(20,139,255," + alpha * 0.56 + ")";
        ctx.beginPath();
        ctx.arc(dustX, dustY, 1.6 + 5 * landingAge, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const pose = airborne
    ? state.player.vy > 0 ? 6 : state.player.jumps >= 2 ? 5 : 4
    : landingAge < 0.08 ? 7 : direction ? 1 + Math.floor(state.time * 13) % 3 : 0;
  const impact = reduced ? 0 : Math.max(0, 1 - landingAge / 0.15);
  const lift = reduced ? 0 : Math.max(0, 1 - jumpAge / 0.14);
  ctx.save();
  ctx.translate(center, feet);
  ctx.scale(visual.facing * (1 + impact * 0.20 - lift * 0.10), 1 - impact * 0.17 + lift * 0.19);
  ctx.shadowColor = airborne ? "#06a8ff" : "#0073ea";
  ctx.shadowBlur = airborne ? 17 : 8;
  ctx.drawImage(atlas, (pose % 4) * TILE, Math.floor(pose / 4) * TILE, TILE, TILE, -DISPLAY / 2, -DISPLAY, DISPLAY, DISPLAY);
  ctx.restore();
  return true;
}
