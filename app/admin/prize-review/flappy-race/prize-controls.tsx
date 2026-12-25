"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { WeeklyPrizeIdentity, useWeeklyPrizeIdentity } from "../weekly-prize-identity";

type Props={playerId:string;week:string;status:string;balanceCents:number;prizeCents:number;credited:boolean};
const money=(cents:number)=>"$"+(cents/100).toFixed(2);
export function FlappyPrizeControls({playerId,week,status,balanceCents,prizeCents,credited}:Props) {
 const identity=useWeeklyPrizeIdentity("flappy-race",week,playerId);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 const router=useRouter();
 async function act(action:"approved"|"rejected"|"needs_additional_review"|"allocate"){
  if(busy)return;
  if(action==="allocate"&&((!identity.eligible||!identity.verified)||status!=="approved"||credited))return;
  const label=action==="allocate"?"ACREDITAR "+money(prizeCents)+" al balance del jugador":action==="approved"?"aprobar al candidato":action==="rejected"?"rechazar al candidato":"solicitar revisión adicional";
  if(!window.confirm("¿Confirmas "+label+"? Esta acción queda registrada. El sistema nunca envía dinero."))return;
  setBusy(true);setMessage("");
  try{
   const endpoint="/api/admin/flappy-race/prizes";
   const payload={week,playerId,action};
   const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),cache:"no-store"});
   const body=await response.json().catch(()=>({message:"Respuesta no disponible"})) as {message?:string};
   if(!response.ok)throw Error(body.message||"No se pudo confirmar la operación.");
   setMessage(body.message||"Operación registrada.");
   router.refresh();
  }catch(e){setMessage(e instanceof Error?e.message:"No se confirmó ningún cambio.");}
  finally{setBusy(false);}
 }
 const buttonStyle={width:"100%",minWidth:0,whiteSpace:"normal" as const,overflowWrap:"anywhere" as const,padding:"0.85rem"};
 return <section style={{display:"grid",gap:"1rem",margin:"1rem 0",minWidth:0}}>
  <h3>Verificación y premios</h3>
  <p><strong>Estado:</strong> {status==="approved"?"Aprobado":status==="rejected"?"Rechazado":status==="pending_review"?"Pendiente de revisión":"Revisión adicional"}</p>
  <WeeklyPrizeIdentity identity={identity} week={week} />
  <div style={{display:"grid",gap:".6rem",padding:"1rem",border:"1px solid #405469",borderRadius:12}}>
   <strong>2. Revisión de partidas y premio</strong>
   <p>Premio: {money(prizeCents)} · Balance actual: {money(balanceCents)} · Tras acreditar: {money(balanceCents+(credited?0:prizeCents))}</p>
   <p>La decisión, la cuenta administradora y la fecha se registran automáticamente en el historial de auditoría.</p>
   <button type="button" className="button button--secondary" style={buttonStyle} disabled={busy||status==="approved"||credited} onClick={()=>void act("approved")}>APROBAR CANDIDATO</button>
   <button type="button" className="button button--primary" style={buttonStyle} disabled={busy||(!identity.eligible||!identity.verified)||status!=="approved"||credited} onClick={()=>void act("allocate")}>{credited?"PREMIO YA ACREDITADO":"VALIDAR Y ACREDITAR PREMIO"}</button>
  </div>
  <p>El pago se registra en el balance global cuando alcance $20, después de pagar por PayPal.</p>
  <details><summary>Otras decisiones administrativas</summary><div style={{display:"grid",gap:".6rem",marginTop:".7rem"}}>
   <button type="button" className="button button--secondary" style={buttonStyle} disabled={busy||credited} onClick={()=>void act("needs_additional_review")}>REVISIÓN ADICIONAL</button>
   <button type="button" className="button button--secondary" style={buttonStyle} disabled={busy||credited} onClick={()=>void act("rejected")}>RECHAZAR CANDIDATO</button>
  </div></details>
  {message&&<p role="status">{message}</p>}
 </section>;
}
