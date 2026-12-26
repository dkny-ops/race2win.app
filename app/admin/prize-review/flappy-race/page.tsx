import { WEEKLY_PRIZE_FIRST_WEEK, weeklyPrizeCentsForRank } from "@/lib/competition/weekly-prizes";
import { WeeklyAdminOverview } from "@/components/game/weekly-admin-overview";
import { FlappyPrizeControls } from "./prize-controls";
import { FlappyAdminControls } from "@/components/game/flappy-admin-controls";
import { BlockPlayerControl } from "../block-player-control";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAuthorizedPrizeAdmin } from "@/lib/security/prize-admin";
import { currentNewYorkTournamentWeek } from "@/lib/competition/scores";
import { parseFlappyWeek } from "@/lib/game/flappy/tournament";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin · Flappy Race", robots: { index: false, follow: false } };
const fmt = (d: string | null) => d ? new Date(d).toLocaleString("es", {timeZone:"America/New_York"}) : "—";
export default async function FlappyReviewPage({searchParams}: {searchParams?: Promise<{week?:string|string[]}>} = {}) {
 const selectedWeek=(await searchParams)?.week;
  const auth = await getAuthorizedPrizeAdmin();
  if (!auth) notFound();
  const { admin } = auth;
  const game = await admin.from("games").select("id").eq("slug","flappy-race").maybeSingle();
  if (game.error || !game.data) throw new Error("Flappy Race no disponible");
  const gameId = game.data.id;
  const monday = new Date(currentNewYorkTournamentWeek()+"T12:00:00Z");
  monday.setUTCDate(monday.getUTCDate()-7);
  const requested = parseFlappyWeek(selectedWeek);
  const previousWeek = requested && requested < currentNewYorkTournamentWeek() ? requested : monday.toISOString().slice(0,10);
  const [winners,prizeReview,pendingRunsFirstPage,pendingRunsSecondPage] = await Promise.all([
    admin.from("provisional_winners").select("id,player_id,tournament_week_start,amount_cents,status,award_type,rank_position,admin_note").eq("game_id",gameId).eq("tournament_week_start",previousWeek).limit(20),
    admin.rpc("flappy_admin_read_prize_cases", {p_actor:auth.context.userId,p_week:previousWeek}),
    admin.rpc("flappy_admin_read", {p_actor:auth.context.userId,p_page:1,p_session:null}),
    admin.rpc("flappy_admin_read", {p_actor:auth.context.userId,p_page:2,p_session:null})
  ]);
  if ([winners,prizeReview,pendingRunsFirstPage,pendingRunsSecondPage].some(r=>r.error)) throw new Error("Error al consultar Flappy Race");
  const prizeCaseStates = new Map<string,string>();
  type RetainedRun = { session_id: string; score: number; verification: string; eligibility: string; completed_at: string | null; tournament_week_start: string | null };
  const retainedRuns: RetainedRun[] = [...(Array.isArray(pendingRunsFirstPage.data) ? pendingRunsFirstPage.data : []), ...(Array.isArray(pendingRunsSecondPage.data) ? pendingRunsSecondPage.data : [])].filter((run): run is RetainedRun =>
    !!run && typeof run === "object" && typeof run.session_id === "string" &&
    typeof run.score === "number" && run.eligibility === "under_review" &&
    run.tournament_week_start === previousWeek,
  );
  const candidates: {playerId:string;username:string;weeklyTotal:number;effectiveRank:number;state:string;scores:number[];dailyTopSeven:{day:string;runs:{sessionId:string;score:number;replayVerified:boolean}[]}[]}[] = [];
  const dossier:unknown = prizeReview.data;
  if (dossier && typeof dossier==="object" && !Array.isArray(dossier) && "enabled" in dossier && dossier.enabled===true && "candidates" in dossier && Array.isArray(dossier.candidates)) {
    for (const candidate of dossier.candidates) {
      if (!candidate || typeof candidate!=="object" || typeof candidate.playerId!=="string" || typeof candidate.state!=="string" || typeof candidate.effectiveRank!=="number" || !Number.isInteger(candidate.effectiveRank) || candidate.effectiveRank<1 || candidate.effectiveRank>3) continue;
      if (["pending_review","needs_additional_review","approved","rejected"].includes(candidate.state)) {
        prizeCaseStates.set(candidate.playerId,candidate.state);
        candidates.push({playerId:candidate.playerId,username:typeof candidate.username==="string"?candidate.username:"",weeklyTotal:typeof candidate.weeklyTotal==="number"?candidate.weeklyTotal:0,effectiveRank:candidate.effectiveRank,state:candidate.state,scores:Array.isArray(candidate.scores)?candidate.scores.filter((v:unknown):v is number=>typeof v==="number"):[],dailyTopSeven:Array.isArray(candidate.dailyTopSeven)?candidate.dailyTopSeven.filter((d:unknown)=>!!d&&typeof d==="object"&&"day" in d&&"runs" in d).map((d:{day:string;runs:{sessionId:string;score:number;replayVerified:boolean}[]})=>({day:d.day,runs:Array.isArray(d.runs)?d.runs:[]})):[]});
      }
    }
  }
  candidates.sort((a,b)=>a.effectiveRank-b.effectiveRank);
  const ids = [...new Set(candidates.map(x=>x.playerId))].filter((x):x is string=>typeof x==="string");
  const balanceResult = ids.length ? await admin.from("prize_balances").select("player_id,available_cents").in("player_id",ids) : {data:[],error:null};
  if (balanceResult.error) throw new Error("No se pudieron verificar los balances");
  const balances = new Map((balanceResult.data??[]).map(x=>[x.player_id,x.available_cents]));
  const profiles = ids.length ? await admin.from("profiles").select("user_id,username").in("user_id",ids) : {data:[],error:null};
  const names = new Map((profiles.data??[]).map(x=>[x.user_id,x.username||x.user_id.slice(0,8)]));
  const name=(id:string)=>names.get(id)||id.slice(0,8);
  const card={border:"1px solid #405469",borderRadius:14,padding:"1rem",marginBottom:".75rem",overflowWrap:"anywhere" as const};
  const reviewCards = candidates.map(t=>{
    const prize=(winners.data??[]).find(x=>x.player_id===t.playerId&&x.award_type==="weekly_tournament");
    return {playerId:t.playerId,rank:t.effectiveRank,weeklyTotal:t.weeklyTotal,status:t.state,username:t.username||name(t.playerId),
      controls:<FlappyPrizeControls key={previousWeek+":"+t.playerId} playerId={t.playerId} week={previousWeek} status={prizeCaseStates.get(t.playerId)??"pending_review"} balanceCents={balances.get(t.playerId)??0} prizeCents={weeklyPrizeCentsForRank(t.effectiveRank)??0} credited={prize?.status==="approved_for_payment"||prize?.status==="paid"} />,
      details:<>
        <p>Estado: {prize?.status??"Pendiente"} · {prize?.admin_note??"Sin observaciones"}</p>
        <p>Importe registrado: {prize?"$"+(Number(prize.amount_cents)/100).toFixed(2):"No asignado"}</p>
        <details><summary>Ver puntuaciones clasificadas</summary><p>{t.scores.length?t.scores.join(" · "):"Sin puntuaciones registradas."}</p></details>
        <details><summary>Ver replays del Top 7 de cada día</summary>
          {t.dailyTopSeven.length?t.dailyTopSeven.map(day=><div key={day.day} style={card}><strong>{day.day}</strong>{day.runs.map((run,index)=><p key={run.sessionId}>#{index+1} · <Link href={"/admin/prize-review/flappy-race/runs/"+run.sessionId}>{run.score.toLocaleString("en-US")} puntos ↗</Link> · {run.replayVerified?"Validada":"Requiere revisión"}</p>)}</div>):<p>Sin Top 7 registrado.</p>}
        </details>
        <BlockPlayerControl playerId={t.playerId} username={name(t.playerId)} />
      </>};
  });
  return <main className="page-section shell narrow flappy-admin-review">
    <h1 className="flappy-admin-page-title">PANEL DE REVISIÓN SEMANAL</h1>
    <form method="get" className="profile-form" style={{margin:"1rem 0"}}><label>Semana de revisión (lunes) <input name="week" type="date" defaultValue={previousWeek} max={monday.toISOString().slice(0,10)} required /></label><button className="button" type="submit">VER SEMANA</button></form>
    <WeeklyAdminOverview game="flappy-race" requestedWeek={typeof selectedWeek==="string"?selectedWeek:undefined} reviewWeek={previousWeek} reviewCards={reviewCards} />
    <div className="button-row" style={{marginBottom:"1.25rem"}}>
      <Link href="/admin/prize-review/auth-401" className="button button--secondary">REVISAR ACCESOS 401 →</Link>
      <Link href="/" className="button button--secondary">← VOLVER A HOME</Link>
      <Link href="/admin/prize-review/flappy-race/players" className="button button--primary">BUSCAR JUGADOR →</Link>
    </div>
    <p>{previousWeek < WEEKLY_PRIZE_FIRST_WEEK ? "Semana de prueba archivada; sin ganadores oficiales ni premios pendientes." : "Solo se muestran los tres primeros puestos oficiales; premios sujetos a revisión humana."}</p>
    {previousWeek >= WEEKLY_PRIZE_FIRST_WEEK && retainedRuns.length > 0 && <section className="profile-card" style={{...card, border:"1px solid rgba(255,193,7,.55)"}}>
      <h2>PARTIDAS RETENIDAS ANTES DEL CIERRE</h2>
      <p>Estas {retainedRuns.length} partidas no están abiertas: el servidor las retuvo para una decisión humana. Revísalas para permitir el cierre automático. Aprobar solo incluye un replay que el servidor ya confirmó; rechazar no modifica balances ni ejecuta pagos.</p>
      {retainedRuns.map(run => <details key={run.session_id} style={{margin:".75rem 0"}}>
        <summary>{fmt(run.completed_at)} · {run.score.toLocaleString("en-US")} puntos · {run.verification === "replay_verified" ? "replay verificado" : "replay no verificable"}</summary>
        <p>Sesión: {run.session_id.slice(0, 8)} · Estado: {run.eligibility}</p>
        <FlappyAdminControls sessionId={run.session_id} replayMatches={run.verification === "replay_verified"} />
      </details>)}
    </section>}
    <h2>ESTADO DEL CIERRE AUTOMÁTICO</h2><p role="status">{previousWeek < WEEKLY_PRIZE_FIRST_WEEK ? "Período de prueba archivado. Cualquier revisión de seguridad se conserva en el historial, sin premios." : candidates.length ? "Expedientes disponibles para revisión humana." : retainedRuns.length ? "Pendiente de revisión de partidas retenidas." : "Sin expedientes disponibles; el servidor procesa el cierre automáticamente."}</p>
    <p style={{ fontSize: ".9rem", opacity: .8 }}>El cierre congela únicamente la clasificación del período. No acredita balances ni ejecuta pagos; después abre los expedientes de los tres candidatos para revisión manual.</p>
    <p>Las solicitudes no autorizan pagos. Las acciones financieras de Flappy requieren integración y validación independiente.</p>
  </main>;
}
