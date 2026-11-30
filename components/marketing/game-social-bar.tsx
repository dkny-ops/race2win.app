"use client";
import { useEffect, useState } from "react";

export function GameSocialBar({ position }: { position: "top" | "bottom" | "over" }) {
  const [desktop, setDesktop] = useState<boolean | null>(null);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 701px)");
    const update = () => setDesktop(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  if (desktop === null || (position !== "over" && (position === "top") !== desktop)) return null;
  return <section aria-label="Advertisement" style={{width:"100%",maxWidth:728,margin:"8px auto",flexShrink:0,pointerEvents:"auto"}}>
    <iframe title="Social Bar advertisement" src="https://ads.racetowin.app/social-bar/" scrolling="no" referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" style={{display:"block",width:"100%",height:100,border:0}} />
  </section>;
}
