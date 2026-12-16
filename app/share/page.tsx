import Link from "next/link";
import Image from "next/image";
import { ShareGameButton } from "@/components/game/share-game-button";
import { getVerifiedUserContext } from "@/lib/supabase/server";
import styles from "./share.module.css";

const games = {
  "race-to-win": { name: "Race To Win", logo: "/images/%20%20%20%20race-to-win-logo-banner.webp..PNG", width: 1536, height: 512, theme: styles.race },
  "flappy-race": { name: "Flappy Race", logo: "/images/flappy-race-wordmark-v4.webp", width: 960, height: 178, theme: styles.flappy },
  "jumping-race": { name: "Jumping Race", logo: "/images/Jump.PNG", width: 1536, height: 512, theme: styles.jumping },
} as const;
type Game = keyof typeof games;

export default async function SharePage({ searchParams }: { searchParams: Promise<{ game?: string | string[] }> }) {
  const value = (await searchParams).game;
  const game: Game | null = typeof value === "string" && Object.hasOwn(games, value) ? value as Game : null;
  let authenticated = false;
  try { authenticated = Boolean(await getVerifiedUserContext()); } catch { /* Authentication failures deny referral issuance. */ }
  const home = process.env.NODE_ENV === "development" ? "http://localhost:3001/" : "https://www.racetowin.app/";
  return <section id="share-compact" className={`${styles.screen} ${game ? games[game].theme : ""}`}>
    {game ? <>
      <header className={styles.banner}><Image src={games[game].logo} alt={games[game].name} width={games[game].width} height={games[game].height} unoptimized priority /></header>
      <div className={styles.card}>
        <p className={styles.eyebrow}>RACE TO WIN COMMUNITY</p>
        <h1>SHARE {games[game].name.toUpperCase()}</h1>
        {authenticated ? <ShareGameButton game={game} /> : <Link className="button button--primary" href={`/sign-in?next=${encodeURIComponent(`/share?game=${game}`)}`}>SIGN IN TO SHARE</Link>}
        <a className={styles.home} href={home}>← BACK TO HOME</a>
      </div>
    </> : <div className={styles.card}><h1>GAME UNAVAILABLE</h1><a className={styles.home} href={home}>← BACK TO HOME</a></div>}
  </section>;
}
