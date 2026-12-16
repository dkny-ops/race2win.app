"use client";

const gameTitles = {
  "race-to-win": "Race To Win",
  "flappy-race": "Flappy Race",
  "jumping-race": "Jumping Race",
} as const;

export function GameCardShareButton({ game }: { game: keyof typeof gameTitles }) {
  const origin = process.env.NODE_ENV === "development" ? "http://localhost:3000" : "https://play.racetowin.app";
  const shareUrl = `${origin}/share?game=${encodeURIComponent(game)}`;
  return (
    <div className="home-card-share">
      <a className="home-card-share__button home-card-share__button--standalone" href={shareUrl} referrerPolicy="strict-origin-when-cross-origin" aria-label={"Share " + gameTitles[game]} title={"Share " + gameTitles[game]}>
        <img src="/icons/share-racetowin.svg" width="27" height="27" alt="" aria-hidden="true" />
      </a>
    </div>
  );
}
