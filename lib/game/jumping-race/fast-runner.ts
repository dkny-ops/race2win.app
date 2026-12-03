import { PLAYER_HEIGHT, type JumpingRaceState } from "./engine";

const TILE = 128;
const DISPLAY = 94 * 1.1;
const TRAIL_LIFETIME = 0.2;
const LANDING_FLASH = 0.1;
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
    if (airborne && state.time - visual.lastSample >= 0.055) {
      visual.trail.push({ x: state.player.x + 17, y: feet - DISPLAY * 0.19, time: state.time });
      if (visual.trail.length > 3) visual.trail.shift();
      visual.lastSample = state.time;
    }
    if (!airborne) visual.trail.length = 0;
    while (visual.trail.length && state.time - visual.trail[0]!.time >= TRAIL_LIFETIME) visual.trail.shift();
    for (const point of visual.trail) {
      const age = state.time - point.time;
      const alpha = 0.30 * (1 - age / TRAIL_LIFETIME);
      const behind = point.x - state.camera - visual.facing * (15 + age * 33);
      ctx.save();
      ctx.shadowColor = "#0088ff";
      ctx.shadowBlur = 4;
      ctx.fillStyle = "rgba(20,190,255," + alpha + ")";
      ctx.fillRect(behind - 4, point.y, 8, 1.3);
      ctx.shadowBlur = 0;
      ctx.fillRect(behind - visual.facing * 7, point.y + Math.sin(point.time * 52) * 4, 1.4, 1.4);
      ctx.restore();
    }
    if (airborne) {
      const glowX = center - visual.facing * 14;
      const glowY = feet - DISPLAY * 0.25;
      const glow = ctx.createRadialGradient(glowX, glowY, 1, glowX, glowY, 16);
      glow.addColorStop(0, "rgba(0,135,255,0.19)");
      glow.addColorStop(1, "rgba(0,135,255,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(glowX - 16, glowY - 16, 32, 32);
    }
    if (visual.landing && landingAge < LANDING_FLASH) {
      const alpha = 0.42 * (1 - landingAge / LANDING_FLASH);
      ctx.fillStyle = "rgba(25,201,255," + alpha + ")";
      ctx.beginPath();
      ctx.ellipse(visual.landing.x - state.camera, visual.landing.y, 8 + landingAge * 42, 1.4, 0, 0, Math.PI * 2);
      ctx.fill();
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
  ctx.drawImage(atlas, (pose % 4) * TILE, Math.floor(pose / 4) * TILE, TILE, TILE, -DISPLAY / 2, -DISPLAY, DISPLAY, DISPLAY);
  ctx.restore();
  return true;
}
