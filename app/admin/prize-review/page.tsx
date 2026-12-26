import { WEEKLY_PRIZE_FIRST_WEEK, weeklyPrizeCentsForRank } from "@/lib/competition/weekly-prizes";
import { WeeklyAdminOverview } from "@/components/game/weekly-admin-overview";
import { RtwCandidateRejection } from "@/components/game/rtw-candidate-rejection";
import { getAuthorizedPrizeAdmin } from "@/lib/security/prize-admin";
import { notFound } from "next/navigation";
import { OwnerEmailCode } from "./owner-email-code";
import { BlockPlayerControl } from "./block-player-control";
import Link from "next/link";
import { ROUTES } from "@/lib/routes";
import { currentNewYorkTournamentWeek } from "@/lib/competition/scores";
import { parseFlappyWeek } from "@/lib/game/flappy/tournament";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin Prize Review", robots: { index: false, follow: false } };

export default async function AdminPrizeReviewPage({searchParams}: {searchParams?: Promise<{week?:string|string[]}>} = {}) {
 const selectedWeek=(await searchParams)?.week;
  const authorization = await getAuthorizedPrizeAdmin();
  if (!authorization) notFound();
  const { admin } = authorization;

  const week = currentNewYorkTournamentWeek();
  const monday = new Date(week + "T12:00:00Z");
  monday.setUTCDate(monday.getUTCDate() - 7);
  const requested = parseFlappyWeek(selectedWeek);
  const previousWeek = requested && requested < week ? requested : monday.toISOString().slice(0, 10);

  const { data: game, error: gameError } = await admin.from("games")
    .select("id").eq("slug", "race-to-win").maybeSingle();
  if (gameError || !game) throw new Error("Prize review unavailable");

  const [totals, winners] = await Promise.all([
    admin.rpc("rtw_admin_read_winner_candidates", { p_actor: authorization.context.userId, p_week: previousWeek })
      .then(result => ({ ...result, data: result.data as Array<{ player_id: string; rank_position: number; weekly_total_score: number; tie_break_status: string; history: Array<{ decision: string; note: string; at: string }> }> | null })),
    admin.from("provisional_winners")
      .select("id,player_id,rank_position,amount_cents,status,allocation_status,award_type")
      .eq("game_id", game.id).eq("tournament_week_start", previousWeek),
  ]);
  if (totals.error || winners.error) throw new Error("Prize review unavailable");

  // Only ranked players (up to three) belong to this weekly winner review.
  const ranked = (totals.data ?? []).filter((entry) => entry.rank_position >= 1 && entry.rank_position <= 3);
  const playerIds = ranked.map((entry) => entry.player_id);
  const profiles = await Promise.all(playerIds.map(async(id)=>{
    const result=await admin.from("profiles").select("username").eq("user_id",id).maybeSingle();
    return [id,result.data?.username??undefined] as const;
  }));
  const identities = new Map(profiles);

  const reviewCards = ranked.map(entry => {
    const winner=(winners.data??[]).find(w=>w.player_id===entry.player_id&&w.award_type==="weekly_tournament");
    const name=identities.get(entry.player_id);
    const expected=weeklyPrizeCentsForRank(entry.rank_position);
    const mismatch=winner?.amount_cents!=null&&winner.amount_cents!==expected;
    return {playerId:entry.player_id,rank:entry.rank_position,weeklyTotal:entry.weekly_total_score,status:entry.tie_break_status,username:name,
      controls:<>
        {mismatch&&<p role="alert">Importe histórico distinto del premio oficial. Requiere revisión antes de acreditar o pagar.</p>}
        <OwnerEmailCode key={previousWeek+":"+entry.player_id} playerId={entry.player_id} week={previousWeek} credited={winner?.status==="approved_for_payment"||winner?.status==="paid"} closed={["paid","expired","disqualified"].includes(winner?.status??"")} />
        <RtwCandidateRejection player={entry.player_id} week={previousWeek} />
      </>,
      details:<>
        <p>Estado del premio: {winner?.status??"Pendiente de revisión administrativa"}</p>
        <p>Premio previsto: {expected!==null?"$"+(expected/100).toFixed(2):"No asignado"}</p>
        <h4>Historial de decisiones del expediente semanal</h4>
        {(entry.history??[]).map((event,index)=><p key={index}>{event.at} · {event.decision} · {event.note}</p>)}
        <BlockPlayerControl playerId={entry.player_id} username={name??"Usuario no disponible"} />
      </>};
  });
  return <section className="page-section shell narrow">
    <p className="eyebrow">OWNER REVIEW · MANUAL APPROVAL</p>
    <h1>Panel de revisión semanal</h1>
    <form method="get" className="profile-form" style={{margin:"1rem 0"}}><label>Semana de revisión (lunes) <input name="week" type="date" defaultValue={previousWeek} max={monday.toISOString().slice(0,10)} required /></label><button className="button" type="submit">VER SEMANA</button></form>
    <WeeklyAdminOverview game="race-to-win" requestedWeek={typeof selectedWeek==="string"?selectedWeek:undefined} reviewWeek={previousWeek} reviewCards={reviewCards} />
    <div className="button-row" style={{ marginTop: "1rem", marginBottom: "1.5rem" }}>
      <Link className="button button--primary" href="/admin/statistics">PLATFORM STATISTICS →</Link>
      <Link className="button button--primary" href="/admin/prize-review/auth-401">REVISAR ACCESOS 401 →</Link>
      <Link className="button button--primary" href="/admin/prize-review/players">VER JUGADORES →</Link>
    </div>
    <p>{previousWeek < WEEKLY_PRIZE_FIRST_WEEK ? "Semana de prueba archivada; sin ganadores oficiales ni premios pendientes." : "Las acciones autorizadas acreditan premios; este panel nunca envía dinero."}</p>
    <p>Las solicitudes no constituyen autorización de pago. Cada caso requiere revisión humana.</p>
    <p><Link href={ROUTES.home}>Back to home</Link></p>
  </section>;
}
