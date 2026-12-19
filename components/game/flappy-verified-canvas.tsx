"use client";
import { claimPendingReferral } from "@/lib/game/referral-claim-client";
import { gameCycleHomeUrl, recordCompletedRun } from "@/lib/game/game-over-cycle";
import { ShareBonusPrompt } from "./share-bonus-prompt";
import { useAdblockGate } from "./adblock-gate";
import { TurnstileScript, TurnstileWidget } from "@/app/sign-in/turnstile-widget";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ShareGameButton } from "./share-game-button";
import { AudioPlayer } from "@/components/layout/site-audio";
import { MAX_TICKS, MAX_INPUTS, MIN_FLAP_TICKS, type FlappyState } from "@/lib/game/flappy/engine";
import { initialFlappyV5 as initialFlappy, stepFlappyV5 as stepFlappy, flappyV5Difficulty } from "@/lib/game/flappy/engine-v5";
import { FLAPPY_COMPETITION_ENABLED } from "@/lib/game/flappy/activation";
import { FlappyOfficialError, prepareFlappyOfficial, prepareFlappyFinalProof, completeFlappyFinalProof, readFlappyAvailability, startFlappyOfficial, checkpointFlappyOfficial, finalizeFlappyOfficial, type FlappyPreflight, type FlappyFinalProof, type FlappySession, type FlappyResult } from "@/lib/game/flappy/official-client";
import { FlappyPerformanceDiagnostics, flappyDiagnosticsEnabled } from "@/lib/game/flappy/performance-diagnostics";

import type { FlappyAvailability } from "@/lib/game/flappy/availability";

// Temporary diagnostic: Flappy runs locally without creating official sessions.
// Keep server-side official verification and prize gates unchanged.
const FLAPPY_TURNSTILE_DIAGNOSTIC_PRACTICE = false;

const BIRD_FRAME_SIZE = 128;
const BIRD_WING_POSES = 9;

function prepareBirdWingFrames(source: HTMLCanvasElement): HTMLCanvasElement[] {
  const frameSize = BIRD_FRAME_SIZE;
  const small = document.createElement("canvas");
  small.width = small.height = frameSize;
  const sourceContext = small.getContext("2d", { willReadFrequently: true });
  if (!sourceContext) return [source];
  sourceContext.drawImage(source, 0, 0, frameSize, frameSize);
  const original = sourceContext.getImageData(0, 0, frameSize, frameSize).data;
  const wingWidth = Math.round(frameSize * 0.52);
  const frames: HTMLCanvasElement[] = [];

  // Distort only the lifted wing. The face, belly and position stay anchored.
  // Bake the poses once so the render loop still draws a single small image.
  for (let pose = 0; pose < BIRD_WING_POSES; pose++) {
    const frame = document.createElement("canvas");
    frame.width = frame.height = frameSize;
    const context = frame.getContext("2d");
    if (!context) return [small];
    const pixels = context.createImageData(frameSize, frameSize);
    pixels.data.set(original);
    const downstroke = pose / (BIRD_WING_POSES - 1) * 0.25 * frameSize;
    for (let y = 0; y < frameSize; y++) {
      const relativeY = y / frameSize;
      const feathers = Math.max(0, Math.min(1, (0.76 - relativeY) / 0.24));
      const wingBand = feathers * feathers * (3 - 2 * feathers);
      if (wingBand === 0) break;
      for (let x = 0; x < wingWidth; x++) {
        const distanceFromShoulder = 1 - x / wingWidth;
        const sourceY = Math.round(y - downstroke * distanceFromShoulder ** 1.45 * wingBand);
        const target = (y * frameSize + x) * 4;
        if (sourceY < 0) { pixels.data[target + 3] = 0; continue; }
        const sample = (sourceY * frameSize + x) * 4;
        for (let channel = 0; channel < 4; channel++) pixels.data[target + channel] = original[sample + channel];
      }
    }
    context.putImageData(pixels, 0, 0);
    frames.push(frame);
  }
  return frames;
}

type Status = "ready" | "starting" | "running" | "validating" | "over" | "rejected";
export function FlappyVerifiedCanvas({ language, authenticated, scoreControls }: { language: "en" | "es"; authenticated: boolean; scoreControls?: ReactNode }) {
  const { requestStart: checkAdblock, isChecking: adblockChecking, dialog: adblockDialog } = useAdblockGate();
  const es = language === "es";
  const [diagnostics] = useState(() => new FlappyPerformanceDiagnostics(flappyDiagnosticsEnabled()));
  const recordDiagnostic = useCallback((kind: "checkpoint" | "turnstile", durationMs?: number) => {
    diagnostics.record({ kind, durationMs });
  }, [diagnostics]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const context = useRef<CanvasRenderingContext2D | null>(null);
  const birdFrames = useRef<CanvasImageSource[]>([]);
  const forestLayer = useRef<HTMLCanvasElement | null>(null);
  const obstacleBody = useRef<HTMLCanvasElement | null>(null);
  const obstacleCap = useRef<HTMLCanvasElement | null>(null);
  const readyAssets = useRef({ bird: false, forest: false, obstacle: false });
  const [assetsReady, setAssetsReady] = useState(false);
  const [pregame, setPregame] = useState<FlappyPreflight | null>(null);
  const [pregameReady, setPregameReady] = useState(false);
  const [pregameToken, setPregameToken] = useState<string | null>(null);
  const [pregameReset, setPregameReset] = useState(0);
  const [finalProof, setFinalProof] = useState<FlappyFinalProof | null>(null);
  const [finalProofToken, setFinalProofToken] = useState<string | null>(null);
  const [autoReplay, setAutoReplay] = useState(false);
  const [status, setStatus] = useState<Status>("ready");
  const [score, setScore] = useState(0);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [result, setResult] = useState<FlappyResult | null>(null);
  const [officialError, setOfficialError] = useState<string | null>(null);
  const [availability, setAvailability] = useState<FlappyAvailability | null>(null);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState<number | null>(null);
  const onPregameToken = useCallback((token: string | null) => setPregameToken(token), []);
  const onFinalProofToken = useCallback((token: string | null) => setFinalProofToken(token), []);
  const refreshPregame = useCallback(async () => {
    if (!authenticated || FLAPPY_TURNSTILE_DIAGNOSTIC_PRACTICE) return;
    setPregameToken(null);
    try { setPregame(await prepareFlappyOfficial()); }
    catch (error) { setPregame(null); setOfficialError(error instanceof FlappyOfficialError ? error.code : "verification_unavailable"); }
  }, [authenticated]);
  useEffect(() => {
    const timer = window.setTimeout(() => void refreshPregame(), 0);
    return () => window.clearTimeout(timer);
  }, [refreshPregame, pregameReset]);
  const markAssetReady = useCallback((asset: "bird" | "forest" | "obstacle") => {
    readyAssets.current[asset] = true;
    if (Object.values(readyAssets.current).every(Boolean)) setAssetsReady(true);
  }, []);
  useEffect(() => {
    context.current = canvas.current?.getContext("2d") ?? null;
    return () => { context.current = null; };
  }, []);
  useEffect(() => {
    const img = new Image();
    const finish = () => markAssetReady("obstacle");
    img.onload=()=>{
      // Crop once before a race instead of down-sampling the large source twice
      // per pipe on every frame.
      const body=document.createElement("canvas"); body.width=54;body.height=1770;
      const cap=document.createElement("canvas"); cap.width=62;cap.height=12;
      const bodyContext=body.getContext("2d"),capContext=cap.getContext("2d");
      if(bodyContext && capContext){
        bodyContext.drawImage(img,264,0,280,1770,0,0,54,1770);
        capContext.drawImage(img,239,1770,325,125,0,0,62,12);
        obstacleBody.current=body;obstacleCap.current=cap;
      }
      finish();
    };
    img.onerror=finish;
    img.src="/images/flappy-obstacle-trunk.png";
    return ()=>{img.onload=null;img.onerror=null;obstacleBody.current=null;obstacleCap.current=null;};
  }, [markAssetReady]);
  useEffect(() => {
    const img = new Image();
    const finish = () => markAssetReady("forest");
    img.onload=()=>{
      // Preserve the portrait game composition before play instead of asking
      // Safari to crop the artwork to the device viewport on every frame.
      const layer=document.createElement("canvas");layer.width=360;layer.height=480;
      const layerContext=layer.getContext("2d");
      if(layerContext){
        const cropWidth=Math.min(img.naturalWidth,img.naturalHeight*.75);
        const cropHeight=Math.min(img.naturalHeight,img.naturalWidth/.75);
        layerContext.drawImage(img,(img.naturalWidth-cropWidth)/2,(img.naturalHeight-cropHeight)/2,cropWidth,cropHeight,0,0,360,480);
        forestLayer.current=layer;
      }
      finish();
    };
    img.onerror=finish;
    img.src="/images/flappy-game-background.webp";
    return ()=>{img.onload=null;img.onerror=null;forestLayer.current=null;};
  }, [markAssetReady]);
  useEffect(() => {
    const img = new Image();
    img.onload=()=>{
      // Remove the dark checkerboard baked into the source artwork.
      const surface=document.createElement("canvas");
      surface.width=img.naturalWidth;surface.height=img.naturalHeight;
      const context=surface.getContext("2d",{willReadFrequently:true});
      if(!context){birdFrames.current=[img];markAssetReady("bird");return;}
      context.drawImage(img,0,0);
      const frame=context.getImageData(0,0,surface.width,surface.height);
      const pixels=frame.data, w=surface.width,h=surface.height;
      const seen=new Uint8Array(w*h), queue:number[]=[];
      const candidate=(idx:number)=>{
        const o=idx*4,r=pixels[o],g=pixels[o+1],b=pixels[o+2];
        return pixels[o+3]>0 && Math.max(r,g,b)-Math.min(r,g,b)<35 && Math.max(r,g,b)<175;
      };
      const push=(idx:number)=>{if(!seen[idx]&&candidate(idx)){seen[idx]=1;queue.push(idx);}};
      for(let x=0;x<w;x++){push(x);push((h-1)*w+x);}
      for(let y=0;y<h;y++){push(y*w);push(y*w+w-1);}
      for(let i=0;i<queue.length;i++){
        const idx=queue[i],x=idx%w,y=Math.floor(idx/w);
        pixels[idx*4+3]=0;
        if(x>0)push(idx-1);if(x<w-1)push(idx+1);
        if(y>0)push(idx-w);if(y<h-1)push(idx+w);
      }
      context.putImageData(frame,0,0);
      birdFrames.current = prepareBirdWingFrames(surface);
      markAssetReady("bird");
    };
    img.onerror=()=>markAssetReady("bird");
    img.src="/images/Flappy-bird%20.png";
    return ()=>{img.onload=null;img.onerror=null;birdFrames.current=[];};
  }, [markAssetReady]);
  const engine = useRef<FlappyState>(initialFlappy(0));
  const inputs = useRef<number[]>([]);
  const official = useRef<FlappySession | null>(null);
  const practiceRun = useRef("");
  const running = useRef(false), busy = useRef(false), origin = useRef(0), nextCheckpoint = useRef(300);
  const pendingFlap = useRef(false), mounted = useRef(true), lastFrame = useRef(0), renderedCountdown = useRef<number | null>(null);
  const renderedScore = useRef(0);
  const snapshot = useRef<{ data: FlappyAvailability; received: number } | null>(null);
  const reading = useRef(false);
  const refreshAvailability = useCallback(async () => {
    if (!authenticated || reading.current) return;
    reading.current = true;
    try {
      await claimPendingReferral();
      const data = await readFlappyAvailability();
      if (mounted.current) {
        snapshot.current = { data, received: performance.now() };
        setAvailability(data); setAvailabilityError(null);
      }
    } catch (error) { if (mounted.current) setAvailabilityError(error instanceof FlappyOfficialError ? error.code : "service_unavailable"); }
    finally { reading.current = false; }
  }, [authenticated]);
  useEffect(() => {
    const initial = window.setTimeout(() => void refreshAvailability(), 0);
    const tick = () => {
      // Availability countdown is outside the full-screen game. Avoid React
      // updates and availability polling while the player is flying.
      if (running.current) return;
      const current = snapshot.current;
      if (current) {
        const until = current.data.nextAvailableAt;
        // Monotonic elapsed time animates server data only. It never grants an attempt.
        const now = Date.parse(current.data.serverNow) + performance.now() - current.received;
        setSeconds(until ? Math.max(0, Math.ceil((Date.parse(until) - now) / 1000)) : null);
        if ((until && now >= Date.parse(until)) || (current.data.activeUntil && now >= Date.parse(current.data.activeUntil))) void refreshAvailability();
      }
    };
    const timer = window.setInterval(tick, 1000);
    const poll = window.setInterval(() => {
      if (!running.current && document.visibilityState === "visible") void refreshAvailability();
    }, 15000);
    const focus = () => { if (!running.current) void refreshAvailability(); };
    window.addEventListener("focus", focus); document.addEventListener("visibilitychange", focus);
    return () => { window.clearTimeout(initial); window.clearInterval(timer); window.clearInterval(poll); window.removeEventListener("focus", focus); document.removeEventListener("visibilitychange", focus); };
  }, [refreshAvailability]);
  const errorMessage = (code: string) => {
    const messages: Record<string, [string, string]> = {
      verification_unavailable: ["No se pudo completar la verificación. La partida no se registró. Inténtalo de nuevo.", "Verification could not be completed. The race was not recorded. Please try again."],
      verified_email_required: ["Verifica tu correo antes de competir.", "Verify your email before competing."],
      identity_conflict: ["Esta identidad ya está asociada a otra cuenta. Contacta con administración.", "This identity is already associated with another account. Contact administration."],
      attempts_exhausted: ["No quedan partidas disponibles. Espera a recuperar un intento.", "No races remaining. Wait for your next attempt."],
      unauthenticated: ["Inicia sesión para jugar una partida oficial.", "Sign in to play an official race."],
      session_active: ["Ya tienes una partida oficial activa. Espera a que termine o caduque.", "You already have an active official race. Wait for it to finish or expire."],
      connection_error: ["No hay conexión. Comprueba tu conexión e inténtalo de nuevo.", "Connection failed. Check your connection and try again."],
      terms_required: ["Acepta los términos antes de competir.", "Accept the Terms before competing."],
      review_required: ["Acceso pendiente de revisión administrativa.", "Game access awaits administrative review."],
      rate_limited: ["Demasiadas solicitudes. Espera unos segundos y vuelve a intentarlo.", "Too many requests. Wait a few seconds and try again."],
      FLAPPY_OFFICIAL_DISABLED: ["La competición oficial no está disponible en este momento.", "Official competition is currently unavailable."],
      evidence_conflict: ["El servidor rechazó esta puntuación. No se guardó ni cuenta para Scores.", "The server rejected this score. It was not saved and does not count in Scores."],
      checkpoint_conflict: ["El servidor rechazó esta puntuación. No se guardó ni cuenta para Scores.", "The server rejected this score. It was not saved and does not count in Scores."],
      replay_rejected: ["El servidor rechazó esta puntuación. No se guardó ni cuenta para Scores.", "The server rejected this score. It was not saved and does not count in Scores."],
      finalize_conflict: ["El servidor rechazó esta puntuación. No se guardó ni cuenta para Scores.", "The server rejected this score. It was not saved and does not count in Scores."],
      future_input: ["El servidor rechazó esta puntuación. No se guardó ni cuenta para Scores.", "The server rejected this score. It was not saved and does not count in Scores."],
      expired: ["El servidor rechazó esta puntuación. No se guardó ni cuenta para Scores.", "The server rejected this score. It was not saved and does not count in Scores."],
    };
    return (messages[code] ?? ["Error del servidor. Vuelve a intentarlo en unos momentos.", "Server error. Please try again shortly."])[es ? 0 : 1];
  };
  const blocked = !FLAPPY_TURNSTILE_DIAGNOSTIC_PRACTICE && authenticated && (!FLAPPY_COMPETITION_ENABLED || !availability || !!availabilityError || (availability.remaining === 0 && (availability.bonusRemaining ?? 0) === 0 && !availability.exempt) || availability.activeUntil !== null);
  const noTickets = !FLAPPY_TURNSTILE_DIAGNOSTIC_PRACTICE && authenticated && !!availability && !availability.exempt && availability.remaining === 0 && (availability.bonusRemaining ?? 0) === 0;
  const recovery = seconds === null ? "…" : `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  const fail = useCallback(() => { running.current = false; if (mounted.current) { setResult(null); setStatus("rejected"); } }, []);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; running.current = false; }; }, [authenticated]);
  useEffect(() => {
    const diagnostic = diagnostics;
    if (!diagnostic.enabled) return;
    const target = window as Window & { __flappyPerformanceDiagnostics?: FlappyPerformanceDiagnostics };
    target.__flappyPerformanceDiagnostics = diagnostic;
    const visibility = () => diagnostic.record({ kind: "visibility", state: document.visibilityState });
    const focus = () => diagnostic.record({ kind: "focus", state: document.hasFocus() ? "focused" : "blurred" });
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("focus", focus);
    window.addEventListener("blur", focus);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("focus", focus);
      window.removeEventListener("blur", focus);
      delete target.__flappyPerformanceDiagnostics;
    };
  }, [diagnostics]);
  const flap = useCallback(() => { if (running.current && performance.now() >= origin.current) pendingFlap.current = true; }, []);
  const start = useCallback(async () => {
    if (busy.current || running.current || blocked || adblockChecking() || !assetsReady || (authenticated && (!pregameToken || !pregame))) return;
    window.dispatchEvent(new Event("rtw-audio-prime-flappy"));
    if (!await checkAdblock()) { window.dispatchEvent(new Event("rtw-audio-cancel-prime-flappy")); setAutoReplay(false); setExpanded(false); return; }
    if (busy.current || running.current) return;
    window.dispatchEvent(new Event("rtw-audio-start-flappy"));
    busy.current = true;
    setOfficialError(null); setStatus("starting"); setAutoReplay(false); setResult(null); setFinalProof(null); setFinalProofToken(null); renderedScore.current = 0; setScore(0);
    try {
      const token = pregameToken;
      const challenge = pregame;
      if (authenticated) { setPregameToken(null); setPregame(null); }
      const session = authenticated && !FLAPPY_TURNSTILE_DIAGNOSTIC_PRACTICE ? await startFlappyOfficial(token!, challenge!.nonce) : null;
      void refreshAvailability();
      if (!mounted.current) return;
      official.current = session;
      // Turnstile paused for replay-only, review-held scoring diagnostic.
      // Guest runs are local practice only: no session, API writes, or official score.
      const seed = session ? session.seed : Math.floor(Math.random() * 2147483647);
      practiceRun.current = crypto.randomUUID();
      engine.current = initialFlappy(seed); inputs.current = []; pendingFlap.current = false;
      nextCheckpoint.current = 300;
      origin.current = session ? performance.now() + (Date.parse(session.startsAt) - Date.parse(session.serverNow)) : performance.now() + 3000;
      if (origin.current <= performance.now()) throw new Error("Start schedule missed");
      const initialCountdown = Math.ceil((origin.current - performance.now()) / 1000);
      renderedCountdown.current = initialCountdown;
      setExpanded(true); setCountdown(initialCountdown);
      canvas.current?.focus({ preventScroll: true });
      running.current = true; lastFrame.current = performance.now(); setStatus("running");
    } catch (error) { setOfficialError(error instanceof FlappyOfficialError ? error.code : "service_unavailable"); fail(); }
    finally { busy.current = false; void refreshAvailability(); }
  }, [authenticated, blocked, assetsReady, adblockChecking, checkAdblock, fail, refreshAvailability, pregame, pregameToken, setOfficialError]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.code === "Space" && document.activeElement === canvas.current) { event.preventDefault(); flap(); }
    };
    window.addEventListener("keydown", key);
    let raf = 0;
    async function submitFinal() {
      if (busy.current || !official.current) { fail(); return; }
      busy.current = true; setStatus("validating");
      try {
        await finalizeFlappyOfficial(official.current, engine.current, inputs.current);
        const challenge = await prepareFlappyFinalProof(official.current.sessionId);
        // The replay is stored first, but it is not publishable until the
        // independent, session-bound final human proof succeeds. Do not set
        // `result` yet: that would make the proof effect treat the run as
        // complete and leave every short score under review.
        if (mounted.current) { setFinalProofToken(null); setFinalProof(challenge); }
      } catch { fail(); }
      finally { busy.current = false; }
    }
    async function checkpoint() {
      if (busy.current || !official.current) return;
      busy.current = true;
      const checkpointStartedAt = performance.now();
      // Freeze this evidence snapshot while rendering continues.
      const snapshot = { ...engine.current, pipes: engine.current.pipes.map(p => ({ ...p })) };
      const evidence = inputs.current.slice();
      try { await checkpointFlappyOfficial(official.current, snapshot, evidence); }
      catch (error) {
        setOfficialError(error instanceof FlappyOfficialError ? error.code : "connection_error");
        fail();
      }
      finally { recordDiagnostic("checkpoint", performance.now() - checkpointStartedAt); busy.current = false; }
    }
    const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
    function draw(time: number) {
      // Schedule first: a transient Safari Canvas exception must never leave
      // the player staring at a permanently frozen last frame.
      raf=requestAnimationFrame(draw);
      const previousFrame = lastFrame.current;
      let engineMs = 0;
      let canvasMs = 0;
      const ctx = context.current, g = engine.current;
      if (running.current) {
        const untilStart = origin.current - time;
        if (untilStart > 0) {
          const nextCountdown = Math.ceil(untilStart / 1000);
          if (renderedCountdown.current !== nextCountdown) {
            renderedCountdown.current = nextCountdown;
            setCountdown(nextCountdown);
          }
        }
        else {
          if (renderedCountdown.current !== null) {
            renderedCountdown.current = null;
            setCountdown(null);
          }
          // Losing seconds of official activity is a safe rejection, never a
          // browser-driven fast-forward. Practice can resume at its own pace.
          if (official.current && time - lastFrame.current > 2000) fail();
          const target = Math.min(MAX_TICKS, Math.floor((time - origin.current) * 60 / 1000));
          const budget = Math.min(target - g.tick, 120);
          const engineStartedAt = performance.now();
          for (let n = 0; n < budget && running.current && !g.dead; n++) {
            const previous = inputs.current.at(-1) ?? -MIN_FLAP_TICKS;
            const apply = pendingFlap.current && g.tick - previous >= MIN_FLAP_TICKS;
            if (apply) { inputs.current.push(g.tick); pendingFlap.current = false; }
            if (inputs.current.length > MAX_INPUTS) { fail(); break; }
            stepFlappy(g, apply);
          }
          engineMs = performance.now() - engineStartedAt;
          // Only update React when the score changes. Re-rendering the entire
          // fullscreen game every animation frame can cause mobile Safari jank.
          if (g.score !== renderedScore.current) {
            renderedScore.current = g.score;
            setScore(g.score);
          }
          if (g.dead && running.current) {
            running.current = false;
            if (official.current) {
              // Wait for any earlier checkpoint before finalizing its prefix.
              if (busy.current) setStatus("validating");
              else void submitFinal();
            } else setStatus("over");
          } else if (g.tick >= MAX_TICKS) fail();
          else if (official.current && g.tick >= nextCheckpoint.current && !busy.current) {
            nextCheckpoint.current = g.tick + 300; void checkpoint();
          }
        }
        lastFrame.current = time;
      }
      if (ctx) try {
        const canvasStartedAt = performance.now();
        // The prepared 3:4 layer preserves the intended composition on tall
        // iPhone screens; it is inexpensive compared with resampling source
        // artwork and never changes the physical game coordinates.
        const forest=forestLayer.current;
        if(forest) ctx.drawImage(forest,0,0);
        else { ctx.fillStyle="#275d4d";ctx.fillRect(0,0,360,480); }
        for(const p of g.pipes){
          const gapHalf=flappyV5Difficulty(g.tick).gapHalf;
          const x=p.x/100, top=(p.gap-gapHalf)/100, bottom=(p.gap+gapHalf)/100;
          const trunk=(y: number,h: number,capY: number,lower=false)=>{
            if(obstacleBody.current && obstacleCap.current && h>0){
              // The bark stays on the existing 54px collision column.
              // Crop the transparent padding; moss is a separate 12px cap.
              const capHeight=Math.min(12,h),bodyHeight=h-capHeight;
              ctx.save();ctx.translate(x,lower ? y+h : y);
              if(lower)ctx.scale(1,-1);
              if(bodyHeight>0)ctx.drawImage(obstacleBody.current,0,0,54,1770,0,0,54,bodyHeight);
              ctx.drawImage(obstacleCap.current,-4,bodyHeight,62,capHeight);
              ctx.restore();return;
            }
            ctx.fillStyle="#6b4128";ctx.fillRect(x,y,54,h);
            ctx.fillStyle="#9b6740";ctx.fillRect(x+8,y,7,h);
            ctx.fillStyle="#422c22";ctx.fillRect(x+36,y,5,h);
            ctx.fillStyle="#347d36";ctx.fillRect(x-4,capY,62,12);
            ctx.fillStyle="#6fb74d";ctx.fillRect(x-2,capY,58,5);
            ctx.strokeStyle="#2e843b";ctx.lineWidth=3;
            ctx.beginPath();ctx.moveTo(x+40,y);ctx.bezierCurveTo(x+16,y+h*.25,x+64,y+h*.6,x+24,y+h);ctx.stroke();
          };
          trunk(0,Math.max(0,top),Math.max(0,top-10));
          trunk(bottom,Math.max(0,480-bottom),bottom,true);
        }
        const frames = birdFrames.current;
        const wingClock = g.tick === 0 ? time / 35 : g.tick;
        const stroke = motionPreference.matches ? 0 : (1 - Math.cos(wingClock * Math.PI / 10)) / 2;
        const bird = frames[Math.round(stroke * (frames.length - 1))];
        if (bird) ctx.drawImage(bird, 62, g.y / 100 - 20, 40, 40);
        else { ctx.fillStyle="#eab308";ctx.beginPath();ctx.arc(82,g.y/100,13,0,Math.PI*2);ctx.fill(); }
        canvasMs = performance.now() - canvasStartedAt;
      } catch {
        // A decoded image can be discarded by mobile Safari under memory
        // pressure. Keep the simulation alive and retry rendering next frame.
        ctx.clearRect(0,0,360,480);
      }
      if (previousFrame > 0 && running.current) diagnostics.record({ kind: "frame", frameMs: time - previousFrame, engineMs, canvasMs, state: official.current ? "official" : "practice" });
    }
    raf=requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("keydown",key); };
  }, [flap, fail, recordDiagnostic, diagnostics]);
  // A collision may occur while its prior checkpoint is in flight. Finish only
  // after that request settles; never send concurrent mutation requests.
  useEffect(() => {
    if (status !== "validating" || !official.current || result || finalProof) return;
    let active = true;
    const timer = window.setInterval(async () => {
      if (busy.current || !active || !official.current) return;
      busy.current=true; window.clearInterval(timer);
      try {
        // A collision can race an in-flight checkpoint. This recovery path
        // must follow the identical final-proof sequence as submitFinal;
        // otherwise the replay is stored under review but can never become a
        // counting result.
        await finalizeFlappyOfficial(official.current,engine.current,inputs.current);
        const challenge=await prepareFlappyFinalProof(official.current.sessionId);
        if(active && mounted.current) { setFinalProofToken(null); setFinalProof(challenge); }
      } catch { if(active) fail(); } finally {busy.current=false;}
    },100);
    return () => {active=false;window.clearInterval(timer);};
  },[status,result,finalProof,fail]);
  useEffect(() => {
    if (!finalProof || !finalProofToken || !official.current || status !== "validating") return;
    let active = true;
    busy.current = true;
    void completeFlappyFinalProof(official.current.sessionId, finalProof.nonce, finalProofToken)
      .then((verified) => { if (active && mounted.current) { setResult(verified); setFinalProof(null); setStatus("over"); } })
      .catch((error) => { if (active && mounted.current) { setOfficialError(error instanceof FlappyOfficialError ? error.code : "verification_unavailable"); setFinalProof(null); fail(); } })
      .finally(() => { busy.current = false; });
    return () => { active = false; };
  }, [finalProof, finalProofToken, status, fail]);
  useEffect(() => {
    if (!autoReplay || status !== "ready") return;
    const timer = window.setTimeout(() => {
      if (!blocked && assetsReady && (!authenticated || (pregame && pregameToken))) {
        void start();
      } else if (officialError || availabilityError || (availability && availability.remaining === 0 && (availability.bonusRemaining ?? 0) === 0 && !availability.exempt)) {
        setAutoReplay(false);
        setExpanded(false);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [autoReplay, status, blocked, assetsReady, authenticated, pregame, pregameToken, start, officialError, availabilityError, availability]);
  useEffect(() => {
    if (!autoReplay) return;
    const timer = window.setTimeout(() => {
      setAutoReplay(false);
      setExpanded(false);
    }, 20000);
    return () => window.clearTimeout(timer);
  }, [autoReplay]);
  useEffect(() => {
    if (status !== "over") return;
    const completedCount = recordCompletedRun("flappy-race", official.current?.sessionId ?? practiceRun.current);
    const timer = window.setTimeout(() => {
      if (completedCount !== null && completedCount >= 2) { window.location.assign(gameCycleHomeUrl()); return; }
      running.current=false; official.current=null; pendingFlap.current=false;
      engine.current=initialFlappy(0); inputs.current=[];
      setExpanded(false);renderedScore.current=0;setScore(0);setCountdown(null);setResult(null);setStatus("ready");
      setFinalProof(null); setFinalProofToken(null);
      if (authenticated) { setPregame(null); setPregameToken(null); setPregameReset(n => n + 1); }
    },3000);
    return () => window.clearTimeout(timer);
  },[status,authenticated]);
  useEffect(() => {
    if (status !== "over" && status !== "rejected") return;
    const timer = window.setTimeout(() => void refreshAvailability(), 0);
    return () => window.clearTimeout(timer);
  }, [status, refreshAvailability]);
  const terminal = status === "over" || status === "rejected";
  return <div style={{textAlign:"center"}}>
    {adblockDialog}
    {FLAPPY_TURNSTILE_DIAGNOSTIC_PRACTICE && !expanded ? <p role="status">TEMPORARY PRACTICE MODE · Scores are not recorded</p> : null}
    {authenticated && pregame && (!expanded || autoReplay) && status === "ready" ? <div style={autoReplay ? {position:"fixed",top:16,left:"50%",transform:"translateX(-50%)",zIndex:10000,maxWidth:320} : {margin:"0 auto 1rem",maxWidth:320}}>
      <TurnstileScript onReady={() => setPregameReady(true)} onError={() => setOfficialError("verification_unavailable")} />
      <TurnstileWidget siteKey={pregame.siteKey} scriptReady={pregameReady} resetNonce={0} label="Verify before playing Flappy Race" action="midrun_human_check" cdata={pregame.nonce} onTokenChange={onPregameToken} />
    </div> : null}
    <div className={expanded ? "flappy-active-frame" : "flappy-ready-frame"} style={expanded ? {position:"fixed",inset:0,zIndex:9999,background:"#071a2c",width:"100vw",height:"100dvh",display:"flex",alignItems:"center",justifyContent:"center",overflow:"hidden"} : {position:"relative",width:"100%",maxWidth:640,margin:"auto"}}>
      <AudioPlayer channel="flappy" playing={status==="starting"||status==="running"} preload="auto" />
      <canvas ref={canvas} width={360} height={480} tabIndex={0} aria-label="Flappy mini game" onPointerDown={() => { canvas.current?.focus({ preventScroll: true }); flap(); }} style={expanded ? {display:"block",width:"100%",height:"100%",objectFit:"contain",touchAction:"none"} : {display:"block",width:"100%",height:"auto",aspectRatio:"3 / 4",objectFit:"fill",border:"1px solid #23617c",borderRadius:12,touchAction:"manipulation"}} />
      {authenticated && !FLAPPY_TURNSTILE_DIAGNOSTIC_PRACTICE ? <span className="rtw-play-count" style={expanded || autoReplay ? {display:"none"} : {top:"calc(62% - 45px)",left:"calc(50% - 95px)"}} aria-live="polite"><span className="rtw-play-count__ticket" aria-hidden="true">◉</span>{availabilityError ? "—/5" : availability?.exempt ? "∞" : availability ? `${availability.remaining + (availability.bonusRemaining ?? 0)}/5` : "…/5"}</span> : null}
      {!expanded && !autoReplay ? <button className="button button--primary" type="button" onClick={() => { if (noTickets) document.getElementById("flappy-share-bonus")?.scrollIntoView({behavior:"smooth",block:"center"}); else void start(); }} disabled={!noTickets && (blocked || !assetsReady || status==="starting" || (authenticated && (!pregame || !pregameToken)))} style={{position:"absolute",top:"62%",left:"50%",transform:"translate(-50%,-50%)",borderRadius:999,border:"2px solid #67e8f9",background:"#0865d8",color:"white",padding:"1rem 2rem",fontSize:"1.3rem",fontWeight:900,cursor:"pointer",opacity:1,boxShadow:"0 0 30px #0369a1"}}>{status==="starting" ? "…" : !assetsReady && !noTickets ? "LOADING…" : "▶ PLAY"}</button> : null}
      {expanded && autoReplay ? <div role="status" style={{position:"absolute",fontWeight:800}}>LOADING…</div> : null}
      {expanded && countdown!==null ? <div aria-live="assertive" style={{position:"absolute",fontSize:"5rem",fontWeight:900,pointerEvents:"none"}}>{countdown}</div> : null}
      {expanded && status==="running" && countdown===null ? <div style={{position:"absolute",top:"max(1rem, env(safe-area-inset-top))",left:16,padding:".5rem 1rem",background:"#071a2ccc",borderRadius:12,pointerEvents:"none",fontWeight:800}}>SCORE: {score}</div> : null}
      {expanded && (terminal || status==="validating") ? <div role="status" style={{position:"absolute",inset:0,display:"flex",flexDirection:"column",alignItems:"center",gap:16,background:"#06121de8",padding:20,overflowY:"auto",justifyContent:"safe center"}}>
        <h2>GAME OVER</h2>
        <p role="status" style={{fontSize:"clamp(1.5rem, 7vw, 2.5rem)",fontWeight:900,margin:0}}>SCORE: {result?.score ?? score}</p>
        {finalProof ? <div style={{minHeight:1}} aria-label="Final human verification"><TurnstileScript onReady={() => setPregameReady(true)} onError={() => { setFinalProof(null); setOfficialError("verification_unavailable"); fail(); }} /><TurnstileWidget siteKey={finalProof.siteKey} scriptReady={pregameReady} resetNonce={0} label="Final Flappy Race verification" action="midrun_human_check" cdata={finalProof.nonce} onTokenChange={onFinalProofToken} /></div> : null}
        {status === "rejected" ? <p role="status">{officialError ? errorMessage(officialError) : (es ? "El servidor no aceptó esta puntuación. No se guardó ni cuenta para Scores." : "The server did not accept this score. It was not saved and does not count in Scores.")}</p> : null}
        {terminal ? <button className="button button--primary" type="button" onClick={() => { if (busy.current || running.current) return; setOfficialError(null); setCountdown(null); setAutoReplay(true); setStatus("ready"); if (authenticated) { setPregame(null); setPregameToken(null); setPregameReset(n => n + 1); void refreshAvailability(); } }}>PLAY AGAIN</button> : null}
      </div> : null}
    </div>
    {!expanded && status === "ready" ? <div className="flappy-top-results">{scoreControls}</div> : null}
    <div className="flappy-start-actions">
      <Link href="https://www.racetowin.app/" className="button button--secondary">← BACK TO HOME</Link>
      {!expanded ? <div className="rtw-game-local-share"><ShareGameButton game="flappy-race" /></div> : null}
      <Link className="rtw-game-how-to-play-link rtw-game-how-to-play-link--flappy flappy-inline-help" href="/games/flappy-race/how-to-play"><span aria-hidden="true">ⓘ</span> HOW TO PLAY</Link>
    </div>
    <p>{es ? "Toca o pulsa ESPACIO para volar. Evita los obstáculos." : "Tap or press SPACE to fly. Dodge the obstacles."}</p>
    {FLAPPY_COMPETITION_ENABLED && !authenticated && !FLAPPY_TURNSTILE_DIAGNOSTIC_PRACTICE ? <p><Link className="button" href="/sign-in?next=%2Fgames%2Fflappy-race">{es ? "COMPETIR · INICIAR SESIÓN" : "COMPETE · SIGN IN"}</Link></p> : null}
    {authenticated && !FLAPPY_TURNSTILE_DIAGNOSTIC_PRACTICE ? <div style={{margin:"1rem auto",maxWidth:360}}>
      {availability && availability.remaining === 0 && !availability.exempt ? <div id="flappy-share-bonus"><ShareBonusPrompt /></div> : null}
      {availability?.nextAvailableAt && !availability.exempt ? <p style={{margin:".5rem 0"}}>{es ? "Próxima partida disponible en" : "Next race available in"}: <strong>{recovery}</strong></p> : null}
      {availability?.remaining === 0 && (availability?.bonusRemaining ?? 0) === 0 && !availability.exempt ? <p role="status">{errorMessage("attempts_exhausted")}</p> : null}
      {availability?.activeUntil && !["running","starting","validating"].includes(status) ? <p role="status">{errorMessage("session_active")}</p> : null}
      {availabilityError ? <p role="alert">{errorMessage(availabilityError)} {availabilityError === "terms_required" ? <Link href="/terms/accept">TERMS</Link> : availabilityError === "review_required" ? <Link href="/support/access">SUPPORT</Link> : availabilityError === "unauthenticated" ? <Link href="/sign-in?next=%2Fgames%2Fflappy-race">SIGN IN</Link> : null} <button type="button" className="button" onClick={() => void refreshAvailability()}>{es ? "REINTENTAR" : "RETRY"}</button></p> : null}
    </div> : <p role="status">{es ? "Modo invitado: juega gratis sin iniciar sesión. La puntuación no se guarda." : "Practice mode: scores are not saved."}</p>}
    {officialError ? <p role="alert">{errorMessage(officialError)} {officialError==="terms_required" ? <Link href="/terms/accept">TERMS</Link> : officialError==="review_required" ? <Link href="/support/access">SUPPORT</Link> : officialError==="unauthenticated" ? <Link href="/sign-in?next=%2Fgames%2Fflappy-race">SIGN IN</Link> : null}</p> : null}
  </div>;
}
