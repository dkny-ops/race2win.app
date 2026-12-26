import type { ReactNode } from "react";
import { WEEKLY_PRIZE_FIRST_WEEK, weeklyPrizeLabelForRank } from "@/lib/competition/weekly-prizes";
import { OtherGameAdminLinks } from "@/components/game/other-game-admin-links";
import { BalanceHistory } from "@/app/admin/prize-review/balance-history";
import { CompetitionIdentityEvidence } from "@/components/game/competition-identity-evidence";
import { AdminSecuritySignals } from "@/components/game/admin-security-signals";
import { getAuthorizedPrizeAdmin } from "@/lib/security/prize-admin";
import { currentNewYorkTournamentWeek } from "@/lib/competition/scores";
import { Auth401Review } from "@/app/admin/prize-review/auth-401/review";

const weekdayLabels=["Lunes","Martes","Miércoles","Jueves","Viernes","Sábado","Domingo"] as const;
const cell = { padding: ".55rem", borderBottom: "1px solid #405469", textAlign: "left" as const };
const weekBefore = (week:string, days:number) => { const d=new Date(week+"T12:00:00Z"); d.setUTCDate(d.getUTCDate()-days); return d.toISOString().slice(0,10); };
export type WeeklyReviewCard = {
 playerId: string; rank: number; weeklyTotal: number; status: string; username?: string; controls: ReactNode; details?: ReactNode;
};
export async function WeeklyAdminOverview({game,requestedWeek,reviewWeek,reviewCards=[]}:{requestedWeek?:string;reviewWeek?:string;reviewCards?:WeeklyReviewCard[];game:"race-to-win"|"flappy-race"|"jumping-race"}) {
 const auth=await getAuthorizedPrizeAdmin();
 if(!auth)return null;
 const {admin}=auth;
 const g=await admin.from("games").select("id").eq("slug",game).maybeSingle();
 if(g.error||!g.data)return <p role="alert">No se pudo consultar el juego.</p>;
 const id=g.data.id;
 const flags=await admin.from("fraud_flags").select("player_id,severity,status,signal_summary,created_at").eq("game_id",id).in("status",["open","under_review","confirmed"]).order("created_at",{ascending:false}).limit(100);
 const names=await Promise.all((flags.data??[]).map(async f=>{const p=await admin.from("profiles").select("username").eq("user_id",f.player_id).maybeSingle();return p.data?.username??f.player_id;}));
 const current=currentNewYorkTournamentWeek();
 const validWeek=typeof requestedWeek==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(requestedWeek)&&Number.isFinite(Date.parse(requestedWeek+"T12:00:00Z"))&&new Date(requestedWeek+"T12:00:00Z").getUTCDay()===1&&requestedWeek<current;
 const week=validWeek?requestedWeek!:weekBefore(current,7);
 const authoritative = week>=WEEKLY_PRIZE_FIRST_WEEK && week===reviewWeek
   ? reviewCards.filter(c=>c.rank>=1&&c.rank<=3&&c.playerId)
   : [];
 const totals={data:authoritative.map(c=>({
   player_id:c.playerId,rank_position:c.rank,weekly_total_score:c.weeklyTotal,tie_break_status:c.status,username:c.username
 }))};
 const prelaunch=week<WEEKLY_PRIZE_FIRST_WEEK;
 const cards=await Promise.all((totals.data??[]).map(async t=>{
 const [profile,identity,daily]=await Promise.all([admin.from("profiles").select("username").eq("user_id",t.player_id).maybeSingle(),t.player_id?admin.auth.admin.getUserById(t.player_id):Promise.resolve({data:{user:null},error:null}),admin.from("daily_top_scores").select("tournament_day,daily_rank,score,validated_run_id").eq("game_id",id).eq("player_id",t.player_id).eq("tournament_week_start",week).lte("daily_rank",7).order("tournament_day").order("daily_rank").limit(49)]);
 const runIds=(daily.data??[]).map(d=>d.validated_run_id);
 const runs=runIds.length?await admin.from("validated_runs").select("id,elapsed_ms,distance_millimeters,eligibility_status").in("id",runIds):{data:[],error:null};
 return {t,profile,identity,daily,runs};
 }));
 return <section className="weekly-admin-overview" style={{margin:"1rem 0"}}>
 <h2 style={{fontSize:"1.5rem"}}>GANADORES SEMANALES · REVISIÓN Y PREMIOS</h2><p>Semana del {week}. {prelaunch?"Historial de pruebas archivado. Sin premios ni solicitudes pendientes.":"Verificación individual, revisión manual y balance global."}</p>
 {!prelaunch&&week!==reviewWeek&&<p>Consulta histórica. <a href={"?week="+encodeURIComponent(week)}>ABRIR EXPEDIENTE DE ESTA SEMANA</a></p>}

 <div className="weekly-admin-winner-grid">
 {[1,2,3].map(rank=>{
 const card=cards.find(c=>c.t.rank_position===rank);
 const t=card?.t, profile=card?.profile, identity=card?.identity, daily=card?.daily, runs=card?.runs;
 const days=weekdayLabels.map((label,i)=>({label,day:weekBefore(week,-i)}));
 const alerts=(flags.data??[]).filter(f=>t?.player_id&&f.player_id===t.player_id);
 const review=!prelaunch&&week===reviewWeek&&t?.player_id ? reviewCards.find(c=>c.playerId===t.player_id&&c.rank===rank) : undefined;
 return <article key={rank} id={t?.player_id?"winner-"+t.player_id:undefined} className="profile-card weekly-admin-winner-card" style={{padding:"1rem",marginBottom:"1rem",overflowWrap:"anywhere",minWidth:0}}>
 <header className="weekly-admin-card-header">
 <h3>#{rank} · {profile?.data?.username??(t&&"username" in t&&typeof t.username==="string"&&t.username?t.username:"Sin jugador registrado")}</h3>
 <p>Correo confirmado: {identity?.data?.user?.email_confirmed_at?identity.data.user.email:"—"}</p>
 <p>Total semanal: <strong>{t?.weekly_total_score??0}</strong> · Estado: {prelaunch?"Prueba archivada":t?.tie_break_status??"—"}</p>
 <p>Premio previsto: <strong>{t&&!prelaunch?weeklyPrizeLabelForRank(rank):"$0.00"}</strong></p>
 </header>
 <section className="weekly-admin-card-finance" aria-label="Verificación y premio semanal" style={{display:"grid",gap:".6rem"}}>
  {prelaunch?<p>Sin premio elegible. Las partidas de prueba no cuentan para pagos.</p>:review ? review.controls : <><button type="button" className="button button--primary" disabled>IDENTIDAD VERIFICADA</button><p>Sin candidato elegible.</p></>}
 </section>
 <section className="weekly-admin-card-balance">
  {t?.player_id ? <BalanceHistory playerId={t.player_id}/> : <section aria-label="Balance global del jugador" style={{margin:"1rem 0",border:"1px solid #3d596b",borderRadius:12,padding:"1rem"}}>
   <p style={{fontWeight:800}}>BALANCE GLOBAL DEL JUGADOR · TODOS LOS JUEGOS</p>
   <p style={{fontSize:"clamp(1.5rem,4vw,2rem)",fontWeight:900}}>$0.00</p>
   <p>Sin jugador ni pago pendiente.</p>
   <button type="button" className="button button--primary" disabled>PAGO EXITOSO · $0.00</button>
   <p>El pago requiere un balance mínimo de $20 y verificación.</p>
  </section>}
 </section>
 <section className="weekly-admin-card-daily">
 <h4>TOP 7 DE CADA DÍA</h4>
 {days.map(({label,day})=>{const rows=(daily?.data??[]).filter(d=>d.tournament_day===day);return <details key={day} className="weekly-admin-day"><summary><span>{label}</span><small> · Total diario: {rows.length?rows.reduce((s,d)=>s+d.score,0):"—"}</small></summary><div className="weekly-admin-day-content"><p className="muted" style={{margin:".4rem 0"}}>{day}</p><div style={{overflowX:"auto"}}><table aria-label={label+" "+day+" · Top 7"} style={{width:"100%",borderCollapse:"collapse"}}><thead><tr>{["Top","Puntos","Tiempo (s)","Distancia (m)","Estado","Detalle"].map(h=><th key={h} style={cell}>{h}</th>)}</tr></thead><tbody>{Array.from({length:7},(_,i)=>{const d=rows.find(d=>d.daily_rank===i+1);const run=runs?.data?.find(r=>r.id===d?.validated_run_id);return <tr key={i}>{[i+1,d?.score??"—",run?.elapsed_ms==null?"—":(run.elapsed_ms/1000).toFixed(2),run?.distance_millimeters==null?"—":(run.distance_millimeters/1000).toFixed(2),run?.eligibility_status??"—"].map((v,j)=><td key={j} style={cell}>{v}</td>)}<td style={cell}>{d&&game==="race-to-win"?<a href={"/admin/prize-review/runs/"+encodeURIComponent(d.validated_run_id)}>Ver</a>:d?<details><summary>Ver</summary><p>Referencia: {d.validated_run_id}</p><p>Verificación adicional: consultar historial.</p></details>:"—"}</td></tr>})}</tbody></table></div></div></details>})}
 </section>
 <section className="weekly-admin-card-report"><h4>INFORME DEL JUGADOR</h4>{t?.player_id?<><AdminSecuritySignals flags={alerts} available={!flags.error}/><CompetitionIdentityEvidence actor={auth.context.userId} player={t.player_id} week={week}/>{!prelaunch&&<OtherGameAdminLinks playerId={t.player_id} currentGame={game} week={week}/>}<details><summary>Errores técnicos y verificación</summary><p>Fallos de FINALIZE, Turnstile, sesiones simultáneas y partidas congeladas: no disponibles en esta consulta. No interpretar como ausencia de incidentes.</p></details><p><a href={game==="race-to-win"?"/admin/prize-review/players":game==="flappy-race"?"/admin/prize-review/flappy-race/players":"/admin/prize-review/jumping-race?week="+week+"&player="+encodeURIComponent(t.player_id)}>Consultar historial del jugador</a></p></>:<p>Sin jugador para consultar.</p>}
 {review?.details&&<details style={{marginTop:"1rem"}}><summary>EXPEDIENTE DEL GANADOR</summary>{review.details}</details>}
 </section>
 <section className="weekly-admin-card-observations"><h4>Observaciones del sistema</h4>{!t?<p>Sin jugador para consultar.</p>:flags.error?<p>No disponibles.</p>:alerts.length?alerts.map((f,i)=><p key={i}>{f.created_at} · {f.severity} · {f.status} · {f.signal_summary}</p>):<p>Sin alertas en los registros consultados.</p>}
 {daily?.error&&<p role="alert">No se pudieron consultar las partidas.</p>}
 </section>
 </article>})}
 </div>
 <style>{`.weekly-admin-day{border:1px solid #3d596b;border-radius:8px;margin:.4rem 0;min-width:0}.weekly-admin-day>summary{padding:.55rem .7rem;cursor:pointer;font-weight:700;list-style-position:inside}.weekly-admin-day>summary small{font-weight:400;opacity:.85}.weekly-admin-day>summary:focus-visible{outline:2px solid currentColor;outline-offset:2px;border-radius:6px}.weekly-admin-day-content{padding:0 .6rem .6rem;min-width:0}.weekly-admin-winner-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;align-items:start}@media(min-width:981px){.weekly-admin-overview{position:relative;left:50%;transform:translateX(-50%);width:calc(100vw - 48px);max-width:1800px}.weekly-admin-winner-grid{grid-template-columns:repeat(3,minmax(0,1fr));width:100%;gap:16px;align-items:stretch}.weekly-admin-winner-card{display:grid;grid-row:span 6;grid-template-rows:subgrid;row-gap:12px;align-items:start}.weekly-admin-card-finance,.weekly-admin-card-balance,.weekly-admin-card-daily,.weekly-admin-card-report{min-width:0}.weekly-admin-winner-grid table{font-size:.85rem;min-width:390px;table-layout:auto!important}.weekly-admin-winner-grid th,.weekly-admin-winner-grid td{padding:.4rem!important;white-space:nowrap;overflow-wrap:normal;word-break:normal}}`}</style>
 <details style={{marginTop:"1.5rem"}}><summary style={{cursor:"pointer",fontWeight:700}}>SEGURIDAD · ACCESOS 401 Y ALERTAS DEL JUEGO</summary>
 <h3 style={{fontSize:"1.15rem"}}>ACCESOS 401</h3><p>Incidentes globales de autenticación; un 401 no demuestra fraude.</p><Auth401Review/>
 <h3>Alertas del juego</h3>{flags.error?<p role="alert">Alertas no disponibles.</p>:!flags.data?.length?<p>Sin alertas en la consulta.</p>:<div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse"}}><thead><tr>{["Jugador","Fecha","Gravedad","Estado","Observaciones"].map(h=><th key={h} style={cell}>{h}</th>)}</tr></thead><tbody>{flags.data.map((f,i)=><tr key={i}>{[names[i],f.created_at,f.severity,f.status,f.signal_summary].map((v,j)=><td key={j} style={cell}>{v??"No disponible"}</td>)}</tr>)}</tbody></table></div>}
 </details></section>;
}
