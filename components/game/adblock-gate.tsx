"use client";

import { useCallback, useRef, useState } from "react";
import { assessAdblockEvidence, type AdblockEvidence } from "@/lib/security/adblock-evidence";

type Privacy = AdblockEvidence["privacy"];
const home = process.env.NODE_ENV === "development" ? "http://localhost:3001" : "https://www.racetowin.app";

async function privacyChoice(): Promise<Privacy> {
  if ((navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true) return "opted-out";
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 1500);
  try {
    const response = await fetch(`${home}/api/ad-preference`, { credentials: "include", cache: "no-store", signal: controller.signal });
    const value: unknown = response.ok ? await response.json() : null;
    if (value && typeof value === "object" && "privacy" in value) {
      const p = value.privacy;
      if (p === "allowed" || p === "opted-out" || p === "unknown") return p;
    }
  } catch { /* A network error is not evidence of an ad blocker. */ }
  finally { window.clearTimeout(timer); }
  return "unknown";
}

async function getResource(path: string): Promise<"loaded" | "failed" | "blocked" | "unknown"> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 1200);
  try {
    const response = await fetch(path, { cache: "no-store", credentials: "omit", signal: controller.signal });
    return response.ok ? "loaded" : "failed";
  } catch {
    return controller.signal.aborted || !navigator.onLine ? "unknown" : "blocked";
  } finally { window.clearTimeout(timer); }
}

export async function inspectAdblock(): Promise<boolean> {
  const privacy = await privacyChoice();
  if (privacy !== "allowed" || !navigator.onLine) return false;
  const bait = document.createElement("div");
  bait.className = "adsbox ad-banner ad-placement";
  bait.setAttribute("aria-hidden", "true");
  bait.style.cssText = "position:fixed;left:-10000px;top:0;width:10px;height:10px;pointer-events:none";
  document.body.appendChild(bait);
  try {
    await new Promise<void>(resolve => window.setTimeout(resolve, 100));
    const style = window.getComputedStyle(bait);
    const hidden = style.display === "none" || style.visibility === "hidden" || bait.offsetHeight === 0 || bait.offsetWidth === 0;
    const [control, resource] = await Promise.all([getResource("/ad-control.txt"), getResource("/ads/banner.js")]);
    return assessAdblockEvidence({ privacy, online: navigator.onLine, controlResource: control === "loaded" ? "loaded" : "failed", baitResource: resource, baitElement: hidden ? "hidden" : "visible" }) === "suspected";
  } finally { bait.remove(); }
}

export function useAdblockGate() {
  const [visible, setVisible] = useState(false);
  const [checking, setChecking] = useState(false);
  const inFlight = useRef(false);
  const isChecking = useCallback(() => inFlight.current, []);
  const requestStart = useCallback(async () => {
    if (inFlight.current) return false;
    inFlight.current = true;
    try {
      const blocked = await inspectAdblock();
      if (blocked) setVisible(true);
      return !blocked;
    } catch {
      // A detector failure is not proof of blocking and must not strand play.
      return true;
    } finally { inFlight.current = false; }
  }, []);
  const retry = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setChecking(true);
    try { if (!await inspectAdblock()) setVisible(false); }
    catch { setVisible(false); }
    finally { inFlight.current = false; setChecking(false); }
  }, []);
  const dialog = visible ? <div role="dialog" aria-modal="true" aria-labelledby="adblock-title" style={{ position: "fixed", inset: 0, zIndex: 2147483647, background: "rgba(0, 8, 22, .94)", display: "grid", placeItems: "center", padding: 24 }}><div style={{ maxWidth: 440, textAlign: "center", color: "white" }}><h2 id="adblock-title">AD BLOCKER DETECTED</h2><p>Advertising supports our free games and cash prizes. Please disable your ad blocker for Race To Win to continue playing.</p><button type="button" className="button button--primary" disabled={checking} onClick={() => void retry()}>{checking ? "CHECKING…" : "RETRY"}</button></div></div> : null;
  return { requestStart, isChecking, dialog };
}
