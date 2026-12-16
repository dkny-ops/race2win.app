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

  function share() {
    // A full navigation keeps authenticated referral generation on the protected origin.
    const origin = process.env.NODE_ENV === "development" ? "http://localhost:3000" : "https://play.racetowin.app";
    try { window.location.assign(`${origin}/share?game=${encodeURIComponent(game)}`); }
    catch { setNotice("SHARING UNAVAILABLE"); }
  }

  return (
    <div className="home-card-share">
      <button className="home-card-share__button home-card-share__button--standalone" type="button" onClick={share} aria-label={"Share " + title} title={"Share " + title}>
        <img src="/icons/share-racetowin.svg" width="27" height="27" alt="" aria-hidden="true" />
      </button>
      {notice ? <span className="home-card-share__notice" role="status">{notice}</span> : null}
    </div>
  );
}
