"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Game = "race-to-win" | "flappy-race" | "jumping-race";

export function ShareGameButton({ game }: { game?: Game }) {
 const [notice, setNotice] = useState("");
 const [prepared, setPrepared] = useState<{ game: Game; url: string } | null>(null);
 const [retry, setRetry] = useState(0);

 useEffect(() => {
  if (!game) return;
  const controller = new AbortController();
  async function prepare() {
   try {
    // Session presence is only a UI hint; the endpoint still verifies identity server-side.
    const { data: { session } } = await createClient().auth.getSession();
    if (controller.signal.aborted) return;
    if (!session) { setPrepared({ game: game!, url: "https://www.racetowin.app/" }); setNotice(""); return; }
    const response = await fetch("/api/referrals/game-code", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({game}), signal: controller.signal });
    if (response.status === 401) {
     if (!controller.signal.aborted) { setPrepared({ game: game!, url: "https://www.racetowin.app/" }); setNotice(""); }
     return;
    }
    if (!response.ok) { setNotice("SHARING UNAVAILABLE"); return; }
    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || !("url" in data) || typeof data.url !== "string") throw new Error("Invalid link");
    const link = new URL(data.url);
    const allowed = link.origin === "https://www.racetowin.app" || (process.env.NODE_ENV === "development" && link.origin === "http://localhost:3001");
    if (!allowed || link.pathname !== "/" || !/^[A-Za-z0-9_-]{32}$/.test(link.searchParams.get("ref") ?? "")) throw new Error("Invalid link");
    if (!controller.signal.aborted) { setPrepared({ game: game!, url: link.toString() }); setNotice(""); }
   } catch { if (!controller.signal.aborted) setNotice("SHARING UNAVAILABLE"); }
  }
  void prepare();
  return () => controller.abort();
 }, [game, retry]);

 async function share() {
  const url = game ? (prepared?.game === game ? prepared.url : "") : "https://www.racetowin.app/";
  if (!url) { setNotice("PREPARING SHARE LINK"); setRetry(value => value + 1); return; }
  try {
   // Invoke Web Share directly in the tap handler: Safari requires user activation.
   if (navigator.share) { await navigator.share({ title: "Race To Win", text: "Discover Race To Win and FlappyRace. Play on our website!", url }); }
   else { await navigator.clipboard.writeText(url); }
   window.location.assign(process.env.NODE_ENV === "development" ? "http://localhost:3001/" : "https://www.racetowin.app/");
  } catch (error) {
   if (error instanceof DOMException && error.name === "AbortError") return;
   setNotice("SHARING UNAVAILABLE");
  }
 }
 return <span style={{display:"inline-flex",flexDirection:"column",alignItems:"center",gap:4}}>
  <button type="button" className="rtw-action rtw-action--placeholder" onClick={()=>void share()} aria-label="Share game"><span className="rtw-share-text">↗ SHARE</span><img className="rtw-share-card-icon" src="/icons/share-racetowin.svg" width="27" height="27" alt="" aria-hidden="true" /></button>
  {notice?<small role="status">{notice}</small>:null}
 </span>;
}
