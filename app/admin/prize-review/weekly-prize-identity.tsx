"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type Game = "race-to-win" | "flappy-race" | "jumping-race";
type IdentityState = { eligible: boolean; verified: boolean; checkedAt: string | null };
const endpoint = "/api/admin/weekly-prize-identity";

export function useWeeklyPrizeIdentity(game: Game, week: string, playerId?: string) {
  const key = playerId ? [game, week, playerId].join(":") : "";
  const [state, setState] = useState<{ key: string; data: IdentityState } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [generated, setGenerated] = useState<{ key: string; code: string } | null>(null);
  const code = generated?.key === key ? generated.code : "";
  const router = useRouter();
  useEffect(() => {
    if (!playerId || !key) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ game, week, playerId });
    void fetch(endpoint + "?" + params, { cache: "no-store", signal: controller.signal })
      .then(async r => { if (!r.ok) throw new Error("No se pudo consultar la verificación."); return await r.json() as IdentityState; })
      .then(data => { if (!controller.signal.aborted) setState({ key, data }); })
      .catch(() => { if (!controller.signal.aborted) setError("Verificación no disponible. Recarga el panel."); });
    return () => controller.abort();
  }, [game, week, playerId, key]);
  const current = state?.key === key ? state.data : null;
  const eligible = current?.eligible === true;
  const verified = current?.verified === true;

  function generate() {
    if (!eligible || verified) return;
    const value = new Uint32Array(1);
    crypto.getRandomValues(value);
    setGenerated({ key, code: String(value[0] % 1_000_000).padStart(6, "0") });
    setError("");
  }

  async function confirm() {
    if (busy || !eligible || verified || !code || !playerId) return;
    if (!window.confirm("¿Confirmas que enviaste personalmente el código al correo confirmado del jugador, lo recibiste por WhatsApp y comparaste ambos? Se registrará esta verificación solo para este juego y semana.")) return;
    setBusy(true); setError("");
    try {
      const r = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ game, week, playerId, confirmedManualMatch: true }) });
      const data = await r.json() as IdentityState & { message?: string };
      if (!r.ok || data.verified !== true || data.eligible !== true) throw new Error(data.message || "No se pudo registrar la verificación.");
      setState({ key, data }); setGenerated(null); router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Verificación no registrada."); }
    finally { setBusy(false); }
  }
  return { current, eligible, verified, code, busy, error, generate, confirm };
}

export function WeeklyPrizeIdentity({ identity, week }: { identity: ReturnType<typeof useWeeklyPrizeIdentity>; week: string }) {
  return <section style={{ display:"grid",gap:".6rem", padding:"1rem",border:"1px solid #405469",borderRadius:12 }}>
    <strong>Verificación de identidad · Semana del {week}</strong>
    {identity.verified
      ? <p role="status">IDENTIDAD VERIFICADA{identity.current?.checkedAt ? " · " + new Date(identity.current.checkedAt).toLocaleString("es-US", { timeZone:"America/New_York" }) : ""}</p>
      : <>
        <p>Envía el código por correo y compáralo con el que el jugador te devuelve por WhatsApp. El sistema registra tu confirmación, no valida el código automáticamente.</p>
        <button type="button" className="button button--secondary" disabled={!identity.eligible || identity.busy} onClick={identity.generate}>GENERAR CÓDIGO</button>
        {identity.code && <><strong style={{fontSize:"1.5rem",letterSpacing:".18em"}}>{identity.code}</strong><button type="button" className="button button--secondary" onClick={()=>void navigator.clipboard?.writeText(identity.code)}>COPIAR CÓDIGO</button></>}
        <button type="button" className="button button--primary" disabled={!identity.eligible || !identity.code || identity.busy} onClick={()=>void identity.confirm()}>IDENTIDAD VERIFICADA</button>
        {!identity.eligible && <p>Disponible al cerrar la semana y confirmar el candidato Top 3.</p>}
      </>}
    {identity.error && <p role="alert">{identity.error}</p>}
  </section>;
}
