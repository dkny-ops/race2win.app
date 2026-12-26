import { WEEKLY_PRIZE_FIRST_WEEK, weeklyPrizeCentsForRank } from "@/lib/competition/weekly-prizes";
import { getAuthorizedPrizeAdmin } from "@/lib/security/prize-admin";
import { currentNewYorkTournamentWeek } from "@/lib/competition/scores";
type GameSlug = "race-to-win"|"flappy-race"|"jumping-race";
const labels:Record<GameSlug,string>={"race-to-win":"RTW","flappy-race":"FLAPPY","jumping-race":"JUMPING"};
export async function OtherGameAdminLinks({playerId,currentGame,week}:{playerId:string;currentGame:GameSlug;week?:string}){
 const auth=await getAuthorizedPrizeAdmin();if(!auth)return null;
 const {admin}=auth;
 const d=new Date(currentNewYorkTournamentWeek()+"T12:00:00Z");d.setUTCDate(d.getUTCDate()-7);
 const period=week??d.toISOString().slice(0,10);
 if(period<WEEKLY_PRIZE_FIRST_WEEK)return null;
 const [games,profile]=await Promise.all([admin.from("games").select("id,slug").in("slug",Object.keys(labels)),admin.from("profiles").select("username").eq("user_id",playerId).maybeSingle()]);
 if(games.error||profile.error||!profile.data)return <p>Otros premios: consulta no disponible.</p>;
 const awards=await admin.from("provisional_winners").select("game_id,status,rank_position,amount_cents").eq("player_id",playerId).eq("award_type","weekly_tournament").eq("tournament_week_start",period);
 if(awards.error)return <p>Otros premios: consulta no disponible.</p>;
 const results=await Promise.all((games.data??[]).filter(g=>g.slug!==currentGame).map(async g=>{
 const slug=g.slug as GameSlug;
 const award=awards.data?.find(a=>a.game_id===g.id);
 if(award&&["disqualified","expired"].includes(award.status))return null;
 let rank=award?.rank_position;
 if(!rank){
 const r=await admin.rpc("rtw_read_official_last_week_winners",{p_game_slug:slug,p_week:period});if(r.error)return {error:true as const,slug};const entries=Array.isArray(r.data)?r.data:[];rank=entries.find((e:{username:string;rank:number})=>e.username===profile.data?.username)?.rank;
 }
 const expected=weeklyPrizeCentsForRank(rank??null);
 if(expected===null)return null;
 const mismatch=!!award&&award.amount_cents!==expected;
 const base=slug==="race-to-win"?"/admin/prize-review":"/admin/prize-review/"+slug;
 return {slug,expected,mismatch,href:base+"?week="+encodeURIComponent(period)+"#winner-"+encodeURIComponent(playerId)};
 }));
 return <section style={{margin:"1rem 0"}}>
 <h4>PREMIOS EN OTROS JUEGOS</h4>
 <div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:"8px",alignItems:"stretch"}}>
 {results.map(r=>!r||"error" in r?null:<a key={r.slug} className="button button--secondary" style={{display:"flex",alignItems:"center",justifyContent:"center",width:"100%",minWidth:0,boxSizing:"border-box",padding:"10px 4px",fontSize:"0.78rem",letterSpacing:"0.02em",whiteSpace:"nowrap",color:"#fff",background:"linear-gradient(180deg,#087ac3,#07548c)",borderColor:"#54cfff"}} href={r.href}>{labels[r.slug]} +${r.expected/100}</a>)}
 </div>
 {results.map(r=>!r?null:"error" in r?<p key={r.slug}>{labels[r.slug]}: no disponible</p>:r.mismatch?<p key={r.slug} role="alert">{labels[r.slug]}: importe histórico distinto; revisar expediente. No es saldo acreditado.</p>:null)}
 {results.every(r=>r===null)&&<p>Sin otros premios identificados.</p>}
 <small>Importes según puestos actuales; sujetos a revisión. Semana {period}.</small>
 </section>;
}
