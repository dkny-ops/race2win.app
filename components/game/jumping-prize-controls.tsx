"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { WeeklyPrizeIdentity, useWeeklyPrizeIdentity } from "@/app/admin/prize-review/weekly-prize-identity";

type Props = {
  enabled: boolean;
  week: string;
  playerId?: string;
  state?: string;
  balanceCents?: number;
  credited?: boolean;
};

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export function JumpingPrizeControls({ enabled, week, playerId, state, balanceCents = 0, credited = false }: Props) {
  const identity = useWeeklyPrizeIdentity("jumping-race", week, enabled ? playerId : undefined);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();
  const canApprove = state === "pending_review" || state === "needs_additional_review";

  async function call(url: string, body: Record<string, unknown>) {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", cache: "no-store", body: JSON.stringify(body) });
    const result = await response.json().catch(() => null) as { message?: string } | null;
    if (!response.ok) throw new Error(result?.message || "La operación no fue aceptada.");
    return result?.message || "Operación registrada.";
  }

  async function activate() {
    if (busy || !window.confirm("¿Activar el programa de premios de Jumping Race desde esta semana? No se crearán premios ni saldos automáticamente.")) return;
    setBusy(true); setMessage("");
    try { setMessage(await call("/api/admin/jumping-race/prizes", { action: "activate", confirmed: true })); router.refresh(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "No se pudo activar el programa."); }
    finally { setBusy(false); }
  }

  async function act(action: "approved" | "rejected" | "needs_additional_review" | "allocate") {
    if (busy || !playerId) return;
    if (action === "approved" && (!canApprove || credited)) return;
    if (action === "allocate" && ((!identity.eligible || !identity.verified) || state !== "approved" || credited)) return;
    const labels = { approved: "aprobar al candidato", rejected: "rechazar al candidato", needs_additional_review: "solicitar revisión adicional", allocate: "acreditar el premio al balance compartido" };
    if (!window.confirm(`¿Confirmas ${labels[action]}? Esta acción queda auditada; el sistema nunca envía dinero.`)) return;
    setBusy(true); setMessage("");
    try {
      const message = action === "allocate"
        ? await call("/api/admin/jumping-race/prizes", { week, playerId, action })
        : await call("/api/admin/jumping-race/review", { week, playerId, action, confirmed: true });
      setMessage(message); router.refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "No se confirmó ningún cambio."); }
    finally { setBusy(false); }
  }

  if (!enabled) return <section className="profile-card" style={{ padding: "1rem", margin: "1rem 0" }}>
    <h3>Programa de premios de Jumping Race</h3>
    <p>Está desactivado. Activarlo inicia elegibilidad desde la semana actual: no convierte resultados históricos en premios ni cambia balances.</p>
    <button className="button button--primary" type="button" disabled={busy} onClick={() => void activate()}>{busy ? "ACTIVANDO…" : "ACTIVAR PROGRAMA DESDE ESTA SEMANA"}</button>
    {message && <p role="status">{message}</p>}
  </section>;

  if (!playerId || !state) return null;
  return <section style={{ display: "grid", gap: ".75rem", margin: "1rem 0" }}>
    <h3>Verificación humana, crédito y pago manual</h3>
    <WeeklyPrizeIdentity identity={identity} week={week} />
    <p>La decisión, la cuenta administradora y la fecha se registran automáticamente en el historial de auditoría.</p>
    <button className="button button--secondary" type="button" disabled={busy || !canApprove || credited} onClick={() => void act("approved")}>APROBAR CANDIDATO</button>
    <button className="button button--primary" type="button" disabled={busy || (!identity.eligible || !identity.verified) || state !== "approved" || credited} onClick={() => void act("allocate")}>{credited ? "PREMIO YA ACREDITADO" : "VALIDAR Y ACREDITAR PREMIO"}</button>
    <p>Balance compartido: {money(balanceCents)}. El crédito nunca realiza un pago.</p>
    <p>El pago se registra en el balance global cuando alcance $20, después de pagar por PayPal.</p>
    <details><summary>Otras decisiones</summary><button className="button button--secondary" type="button" disabled={busy || credited} onClick={() => void act("needs_additional_review")}>REVISIÓN ADICIONAL</button><button className="button button--secondary" type="button" disabled={busy || credited} onClick={() => void act("rejected")}>RECHAZAR CANDIDATO</button></details>
    {message && <p role="status">{message}</p>}
  </section>;
}
