"use client";
import { useEffect, useRef, useState } from "react";

type Channel = "site" | "race" | "flappy";
export type GameAudioChannel = Exclude<Channel, "site"> | "jumping";
const SOURCES: Record<Channel,string> = { site: "/Music%201.mp3", race: "/Race1.mp3", flappy: "/Flappy10.mp3" };
const VOLUME: Record<Channel,number> = { site: .22, race: .42, flappy: .42 };
const active = new Map<Channel | GameAudioChannel,HTMLAudioElement>();
function syncSite() {
 const site = active.get("site");
 if (!site) return;
 const gameActive = [...active.keys()].some((channel) => channel !== "site");
 if (document.hidden || gameActive || sessionStorage.getItem("rtw-site-paused")==="1") site.pause();
 else void site.play().catch(()=>{});
}
export function claimGameAudio(channel: GameAudioChannel, element: HTMLAudioElement) {
 const existing = active.get(channel);
 if (existing && existing !== element) existing.pause();
 active.set(channel, element);
 syncSite();
}
export function releaseGameAudio(channel: GameAudioChannel, element?: HTMLAudioElement) {
 if (!element || active.get(channel) === element) active.delete(channel);
 syncSite();
}
export function AudioPlayer({ channel, playing = true, showControls = true, preload = "none" }: { channel:Channel; playing?:boolean; showControls?:boolean; preload?: "none" | "metadata" | "auto" }) {
 const audio = useRef<HTMLAudioElement|null>(null);
 const primedVolume = useRef<number|null>(null);
 const [volume,setVolume] = useState(VOLUME[channel]);
 const [open,setOpen] = useState(false);
 const [muted,setMuted] = useState(false);
 useEffect(()=>{
  const element = new Audio();
  // Game audio is warmed before PLAY when requested. This avoids forcing
  // mobile Safari to download and decode a multi-megabyte MP3 in the first
  // animation frames, while preserving the user's explicit start gesture.
  element.preload=preload; element.src=SOURCES[channel]; element.loop=true;
  const stored = Number(localStorage.getItem("rtw-volume-"+channel));
  const initial = localStorage.getItem("rtw-volume-"+channel) !== null && Number.isFinite(stored) ? Math.max(0,Math.min(1,stored)) : VOLUME[channel];
  element.volume=initial;
  const stateTimer=window.setTimeout(()=>{setVolume(initial);setMuted(initial===0);},0);
  audio.current=element;
  const onVisibilityChange=()=>{
   if(document.hidden){element.pause();return;}
   if(channel==="site"){syncSite();return;}
   if(active.get(channel)===element && !element.muted && element.volume>0) void element.play().catch(()=>{});
  };
  const onPageHide=()=>element.pause();
  document.addEventListener("visibilitychange",onVisibilityChange);
  window.addEventListener("pagehide",onPageHide);
  const removeVisibility=()=>{document.removeEventListener("visibilitychange",onVisibilityChange);window.removeEventListener("pagehide",onPageHide);};
  if(channel==="site") {
   active.set(channel,element);
   const unlock=()=>{syncSite();};
   const toggle=()=>{const paused=sessionStorage.getItem("rtw-site-paused")==="1";sessionStorage.setItem("rtw-site-paused",paused?"0":"1");syncSite();window.dispatchEvent(new Event("rtw-site-audio-state"));};
   document.addEventListener("pointerdown",unlock);
   window.addEventListener("rtw-site-toggle",toggle);
   syncSite();
   return ()=>{window.clearTimeout(stateTimer);document.removeEventListener("pointerdown",unlock);window.removeEventListener("rtw-site-toggle",toggle);element.pause();active.delete(channel);removeVisibility();};
  }
  return ()=>{window.clearTimeout(stateTimer);element.pause();active.delete(channel);removeVisibility();syncSite();};
 },[channel,preload]);
 useEffect(()=>{
  if(channel==="site")return;
  const element=audio.current;if(!element)return;
  if(playing){active.set(channel,element);syncSite();if(!document.hidden) void element.play().catch(()=>{});}
  else {element.pause();active.delete(channel);syncSite();}
 },[channel,playing]);
 useEffect(()=>{
  if(channel==="site")return;
  const prime=()=>{const element=audio.current;if(element&&!document.hidden){if(primedVolume.current===null)primedVolume.current=element.volume;element.volume=0;void element.play().catch(()=>{});}};
  const cancel=()=>{const element=audio.current;if(element&&primedVolume.current!==null){element.pause();element.volume=primedVolume.current;primedVolume.current=null;}};
  const begin=()=>{const element=audio.current;if(element){if(primedVolume.current!==null){element.volume=primedVolume.current;primedVolume.current=null;}active.set(channel,element);syncSite();if(!document.hidden) void element.play().catch(()=>{});}};
  window.addEventListener("rtw-audio-start-"+channel,begin);
  window.addEventListener("rtw-audio-prime-"+channel,prime);
  window.addEventListener("rtw-audio-cancel-prime-"+channel,cancel);
  return ()=>{window.removeEventListener("rtw-audio-start-"+channel,begin);window.removeEventListener("rtw-audio-prime-"+channel,prime);window.removeEventListener("rtw-audio-cancel-prime-"+channel,cancel);};
 },[channel]);
 if(channel==="site" || !showControls)return null;
 return <div style={{position:"absolute",top:12,right:12,zIndex:10001,display:"flex",alignItems:"center",gap:6,background:"#071a2cdd",padding:6,borderRadius:14}} onPointerDown={e=>e.stopPropagation()}>
  <button type="button" aria-label={open?"Hide volume":"Show volume"} onClick={()=>setOpen(v=>!v)} style={{background:"transparent",color:"white",border:0,fontSize:22,cursor:"pointer"}}>{muted?"🔇":"🔊"}</button>
  {open?<><input aria-label="Music volume" type="range" min="0" max="1" step=".05" value={volume} onChange={e=>{const v=Number(e.target.value);setVolume(v);setMuted(v===0);if(audio.current){audio.current.volume=v;if(v>0&&playing)void audio.current.play().catch(()=>{});}localStorage.setItem("rtw-volume-"+channel,String(v));}} style={{width:90}}/><button type="button" aria-label="Mute music" onClick={()=>{const next=!muted;setMuted(next);if(audio.current)audio.current.muted=next;}}>{muted?"ON":"OFF"}</button></>:null}
 </div>;
}
export function SiteAudioSettings(){
 const [paused,setPaused]=useState(true);
 useEffect(()=>{const update=()=>setPaused(sessionStorage.getItem("rtw-site-paused")==="1");update();window.addEventListener("rtw-site-audio-state",update);return()=>window.removeEventListener("rtw-site-audio-state",update);},[]);
 return <button type="button" className="site-language-settings__select" onClick={()=>window.dispatchEvent(new Event("rtw-site-toggle"))}>{paused?"▶ PLAY WEBSITE MUSIC":"⏸ PAUSE WEBSITE MUSIC"}</button>;
}
