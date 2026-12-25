"use client";
import {useState} from "react";
export function GlobalPaymentButton({playerId,amountCents,ready}:{playerId:string;amountCents:number;ready:boolean}){
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 const amount="$"+(amountCents/100).toFixed(2);
 async function confirm(){
  if(busy||amountCents<2000||!ready)return;
  if(!window.confirm("¿Confirmas que YA pagaste "+amount+" al jugador por PayPal por todos sus premios aprobados? Esta acción registra el pago externo."))return;
  setBusy(true);setMessage("");
  try{
   const r=await fetch("/api/admin/global-payment",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({playerId,amountCents,confirmedPaidByOwner:true}),cache:"no-store"});
   const data=await r.json();
   if(!r.ok||data.paidCents!==amountCents)throw new Error(data.message||"No se pudo confirmar el pago.");
   window.location.reload();
  }catch(e){setMessage(e instanceof Error?e.message:"No se pudo confirmar el pago.");setBusy(false);}
 }
 return <div><button type="button" className="button button--primary" disabled={busy||amountCents<2000||!ready} onClick={()=>void confirm()}>{busy?"Registrando...":"PAGO EXITOSO · "+amount}</button><p>Solo después de pagar por PayPal. Mínimo $20 y verificación registrada de todos los premios incluidos. {!ready && amountCents>=2000 ? "Hay premios o comprobaciones pendientes." : ""}</p>{message&&<p role="alert">{message}</p>}</div>;
}
