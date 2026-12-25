"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { WeeklyPrizeIdentity, useWeeklyPrizeIdentity } from "./weekly-prize-identity";

export function OwnerEmailCode({ playerId, week, credited = false, closed = false }: {
  playerId: string; week: string; credited?: boolean; closed?: boolean
}) {
  const identity = useWeeklyPrizeIdentity("race-to-win", week, playerId);
  const [busy,setBusy] = useState(false);
  const [validated,setValidated] = useState(false);
  const [message,setMessage] = useState("");
  const router = useRouter();
  async function validateBalance() {
    if (busy || validated || credited || closed || !identity.eligible || !identity.verified) return;
    if (!window.confirm("¿Confirmas que revisaste las partidas y autorizas acreditar este premio al balance?")) return;
    setBusy(true);
    try {
      const r = await fetch("/api/admin/validate-winner-balance", {
        method:"POST",headers:{"Content-Type":"application/json"},cache:"no-store",
        body:JSON.stringify({playerId,week,confirmedReviewed:true})
      });
      const result = await r.json().catch(() => null) as {message?:string} | null;
      if (!r.ok) throw new Error(result?.message || "No se pudo validar el balance.");
      setValidated(true); setMessage("Premio acreditado. No se ha realizado ningún pago."); router.refresh();
    } catch(e) { setMessage(e instanceof Error ? e.message : "No se pudo validar el balance."); }
    finally { setBusy(false); }
  }
  return <div style={{display:"grid",gap:".75rem",marginBottom:"1rem"}}>
    <WeeklyPrizeIdentity identity={identity} week={week} />
    <button type="button" className="button button--primary" disabled={busy||validated||credited||closed||!identity.eligible||!identity.verified} onClick={()=>void validateBalance()}>
      {validated||credited?"PREMIO YA ACREDITADO":"VALIDAR Y ACREDITAR PREMIO"}
    </button>
    <p>El pago se registra en el balance global cuando alcance $20, después de pagar por PayPal.</p>
    {message && <p role="status">{message}</p>}
  </div>;
}
