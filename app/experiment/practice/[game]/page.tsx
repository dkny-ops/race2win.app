import { notFound } from "next/navigation";
import { RaceToWinGame } from "@/components/game/race-to-win/race-to-win-game";
import { FlappyRacePage } from "@/components/game/flappy-race-page";
import { JumpingRaceGame } from "@/components/game/jumping-race-game";
export const dynamic = "force-dynamic";
export default async function Page({params}: {params: Promise<{game:string}>}) {
  if (process.env.VERCEL_ENV !== "preview" || !process.env.RTW_EXPERIMENT_PARENT_ORIGIN) notFound();
  const {game} = await params;
  return <section className="experiment-game" aria-label="Unranked practice">{game === "race-to-win" ? <RaceToWinGame canStartOfficial={false}/> : game === "flappy-race" ? <FlappyRacePage authenticated={false}/> : game === "jumping-race" ? <JumpingRaceGame practiceOnly/> : notFound()}</section>;
}
