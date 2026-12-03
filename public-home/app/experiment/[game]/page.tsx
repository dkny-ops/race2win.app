import { notFound } from "next/navigation";
import { headers, cookies } from "next/headers";
export const dynamic = "force-dynamic";
const games = ["race-to-win", "flappy-race", "jumping-race"];
const monetag = `<script>(function(s){s.dataset.zone='12400457',s.src='https://nap5k.com/tag.min.js'})([document.documentElement, document.body].filter(Boolean).pop().appendChild(document.createElement('script')))</script>`;
export default async function Page({params,searchParams}: {params:Promise<{game:string}>,searchParams:Promise<{ads?:string}>}) {
 const origin=process.env.RTW_EXPERIMENT_GAME_ORIGIN;
 if(process.env.VERCEL_ENV !== "preview" || !origin || !/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(origin)) notFound();
 const {game}=await params;
 if(!games.includes(game)) notFound();
 const choice=(await searchParams).ads;
 const h=await headers(); const c=await cookies();
 const showAds=process.env.RTW_EXPERIMENT_MONETAG_ENABLED==="true" && choice==="yes" && h.get("sec-gpc")!=="1" && !c.getAll().some(({name}) => /^(?:__Host-rtw-(?:auth|otp)|sb-.*-auth-token|rtw_otp_)/.test(name));
 return <section className="experiment-shell" style={{maxWidth:1100,margin:"auto",padding:12}}><h1 style={{fontSize:"1.25rem"}}>{game}</h1><p>Unranked. No prizes or official scores.</p><nav>{games.map(g=><a key={g} href={"/experiment/"+g+(choice==="yes"?"?ads=yes":"")} style={{marginRight:12}}>{g}</a>)}</nav><p>Monetag may use cookies and similar technologies. <a href="?ads=yes">Allow test ads</a> · <a href="?ads=no">Continue without ads</a></p><p><a href={origin+"/experiment/practice/"+game} target="_blank" rel="noopener noreferrer">Open practice directly if the frame is blank</a></p><iframe title={game} src={origin+"/experiment/practice/"+game} sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" style={{width:"100%",height:"85dvh",border:0}}/>{showAds?<div dangerouslySetInnerHTML={{__html:monetag}}/>:null}</section>;
}
