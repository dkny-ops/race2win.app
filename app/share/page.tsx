import Link from "next/link";
import { ShareGameButton } from "@/components/game/share-game-button";
import { getVerifiedUserContext } from "@/lib/supabase/server";

const games = { "race-to-win": "Race To Win", "flappy-race": "Flappy Race", "jumping-race": "Jumping Race" } as const;
type Game = keyof typeof games;

export default async function SharePage({ searchParams }: { searchParams: Promise<{ game?: string | string[] }> }) {
  const value = (await searchParams).game;
  const game: Game | null = typeof value === "string" && Object.hasOwn(games, value) ? value as Game : null;
  let authenticated = false;
  try { authenticated = Boolean(await getVerifiedUserContext()); } catch { /* Authentication failures deny referral issuance. */ }
  const home = process.env.NODE_ENV === "development" ? "http://localhost:3001/" : "https://www.racetowin.app/";
  return <section id="share-compact" className="shell" style={{textAlign:"center",padding:"2rem 1rem"}}>
    {game ? <><h1>SHARE {games[game].toUpperCase()}</h1>{authenticated ? <ShareGameButton game={game} /> : <p><Link className="button button--primary" href={`/sign-in?next=${encodeURIComponent(`/share?game=${game}`)}`}>SIGN IN TO SHARE</Link></p>}</> : <h1>GAME UNAVAILABLE</h1>}
    <p><a href={home}>BACK TO HOME</a></p>
  </section>;
}
