import { PLAYER_HEIGHT, type JumpingRaceState } from "./engine";

const TILE = 128;
const DISPLAY = 94 * 1.1;
const TRAIL_LIFETIME = 0.4;
const TRAIL_COUNT = 5;
const LANDING_FLASH = 0.2;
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
    if (airborne && state.time - visual.lastSample >= TRAIL_LIFETIME / TRAIL_COUNT) {
      visual.trail.push({ x: state.player.x + 17, y: feet - DISPLAY * 0.19, time: state.time });
      if (visual.trail.length > TRAIL_COUNT) visual.trail.shift();
      visual.lastSample = state.time;
    }
    while (visual.trail.length && state.time - visual.trail[0]!.time >= TRAIL_LIFETIME) visual.trail.shift();
    for (const point of visual.trail) {
      const age = state.time - point.time;
      const alpha = 0.60 * (1 - age / TRAIL_LIFETIME);
      const behind = point.x - state.camera - visual.facing * (15 + age * 33);
      ctx.save();
      ctx.shadowColor = "#0088ff";
      ctx.shadowBlur = 9;
      ctx.fillStyle = "rgba(0,220,255," + alpha + ")";
      ctx.fillRect(behind - 7, point.y, 14, 2.3);
      if (airborne) {
        const sx = behind - visual.facing * 10;
        const sy = point.y + Math.sin(point.time * 52) * 9;
        const radius = 1.7 + alpha * 3;
        ctx.beginPath();
        ctx.moveTo(sx, sy - radius * 1.4);
        ctx.lineTo(sx + radius, sy);
        ctx.lineTo(sx, sy + radius * 1.4);
        ctx.lineTo(sx - radius, sy);
        ctx.fill();
      }
      ctx.restore();
    }
    if (airborne) {
      const glowX = center - visual.facing * 5;
      const glowY = feet - DISPLAY * 0.39;
      const radius = DISPLAY * 0.38;
      const glow = ctx.createRadialGradient(glowX, glowY, 1, glowX, glowY, radius);
      glow.addColorStop(0, "rgba(0,205,255,0.70)");
      glow.addColorStop(0.46, "rgba(0,123,255,0.43)");
      glow.addColorStop(1, "rgba(0,98,255,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(glowX - radius, glowY - radius, radius * 2, radius * 2);
    }
    if (visual.landing && landingAge < LANDING_FLASH) {
      const alpha = 0.74 * (1 - landingAge / LANDING_FLASH);
      ctx.save();
      ctx.shadowColor = "#009dff";
      ctx.shadowBlur = 12;
      ctx.fillStyle = "rgba(25,201,255," + alpha + ")";
      ctx.beginPath();
      ctx.ellipse(visual.landing.x - state.camera, visual.landing.y, 12 + landingAge * 55, 2.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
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
