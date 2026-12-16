"use client";

import { useState } from "react";

const gameTitles = {
  "race-to-win": "Race To Win",
  "flappy-race": "Flappy Race",
  "jumping-race": "Jumping Race",
} as const;

export function GameCardShareButton({ game }: { game: keyof typeof gameTitles }) {
  const [notice, setNotice] = useState("");
  const title = gameTitles[game];

  const origin = process.env.NODE_ENV === "development" ? "http://localhost:3000" : "https://play.racetowin.app";
  const shareUrl = `${origin}/share?game=${encodeURIComponent(game)}`;
  function share() {
    // The protected window has no opener and never sends a referral to Home.
    try { window.open(shareUrl, "_blank", "noopener,noreferrer,popup,width=420,height=440"); setNotice("OPEN SHARING"); }
    catch { setNotice("OPEN SHARING"); }
  }

  return (
    <div className="home-card-share">
      <button className="home-card-share__button home-card-share__button--standalone" type="button" onClick={share} aria-label={"Share " + title} title={"Share " + title}>
        <img src="/icons/share-racetowin.svg" width="27" height="27" alt="" aria-hidden="true" />
      </button>
      {notice ? <a className="home-card-share__notice" href={shareUrl} target="_blank" rel="noopener noreferrer">{notice}</a> : null}
    </div>
  );
}
