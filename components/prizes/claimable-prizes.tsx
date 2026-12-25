"use client";

import { useEffect, useState } from "react";
import { usePlayerLanguage } from "@/lib/i18n/use-player-language";

import type { ClaimablePrize, ClaimablePrizeResponse } from "@/lib/competition/types";

function prizeName(type: ClaimablePrize["awardType"]) {
  return type === "weekly_tournament" ? "WEEKLY TOURNAMENT" : "WEEKLY SHARES";
}

function prizeAmount(cents: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

export function ClaimablePrizes() {
  const [language] = usePlayerLanguage();
  const es = language === "es";
  const [data, setData] = useState<ClaimablePrizeResponse | null>(null);
  type Contact = { game: string; gameName: string; week: string; rankPosition: number; prizeCents: number; whatsappUrl: string };
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [paymentContact, setPaymentContact] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch("/api/prizes/claimable", { cache: "no-store" });
        if (!response.ok) return;
        const responseData = await response.json() as ClaimablePrizeResponse;
        setData(responseData);
      } catch {
        // Prize eligibility is intentionally quiet here; no client value is authoritative.
      }
    })();
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch("/api/prizes/winner-contact", { cache: "no-store" });
        if (!response.ok) return;
        const result = await response.json() as { claims?: Contact[]; paymentWhatsappUrl?: string | null };
        setContacts(Array.isArray(result.claims) ? result.claims.filter(c =>
          [1,2,3].includes(c.rankPosition) && typeof c.whatsappUrl === "string" && c.whatsappUrl.startsWith("https://wa.me/")
        ) : []);
        if (typeof result.paymentWhatsappUrl === "string" && result.paymentWhatsappUrl.startsWith("https://wa.me/")) setPaymentContact(result.paymentWhatsappUrl);
      } catch {
        // Contact is optional and never affects financial state.
      }
    })();
  }, []);

  if (!data && contacts.length === 0 && !paymentContact) return null;

  return <section className="profile-card" aria-labelledby="claim-prize-title">
    <p className="eyebrow">{es ? "RECLAMAR PREMIO" : "PRIZE CLAIM"}</p>
    <h2 id="claim-prize-title">{es ? "MI BILLETERA" : "MY WALLET"}</h2>
    
    <p className="profile-warning">{es ? "SALDO DISPONIBLE" : "AVAILABLE BALANCE"} · {prizeAmount(data?.eligibleBalanceCents ?? 0)}</p>
    <p className="profile-warning">{es ? "RETIRO MÍNIMO" : "MINIMUM WITHDRAWAL"} · $20.00</p>
    <p className="profile-warning">{es ? "Tu premio es provisional y está sujeto a revisión de elegibilidad y fraude antes del pago." : "Your prize is provisional and remains subject to eligibility and fraud review before payment."}</p>
    {contacts.map(contact => <div className="profile-form" key={contact.game+":"+contact.week}>
      <p className="profile-warning">{contact.gameName} · {es ? "Semana" : "Week of"} {contact.week} · #{contact.rankPosition} · {prizeAmount(contact.prizeCents)}</p>
      <p>{es ? "Contacta al propietario por WhatsApp para verificar tu identidad y acreditar este premio. No necesitas alcanzar $20 para verificarlo. El propietario dispone de 48 horas desde que recibe tu mensaje para responder." : "Contact the owner on WhatsApp to verify your identity and claim this prize. You do not need $20 to verify your prize. The owner has 48 hours after receiving your message to respond."}</p>
      <a className="button button--primary" href={contact.whatsappUrl} target="_blank" rel="noopener noreferrer" aria-label={es ? "Verificar premio por WhatsApp" : "Verify prize via WhatsApp"} style={{display:"inline-flex",alignItems:"center",justifyContent:"center",width:56,height:56,borderRadius:"50%",padding:10}}><svg viewBox="0 0 32 32" width="32" height="32" role="img" aria-hidden="true" fill="currentColor"><path d="M16 .8A15.1 15.1 0 0 0 3 23.6L.9 31l7.6-2A15.2 15.2 0 1 0 16 .8Zm0 27.6a12.3 12.3 0 0 1-6.3-1.7l-.5-.3-4.5 1.2 1.2-4.4-.3-.5A12.5 12.5 0 1 1 16 28.4Zm6.9-9.3c-.4-.2-2.3-1.1-2.7-1.3-.3-.1-.6-.2-.8.2-.3.4-1 1.3-1.2 1.5-.2.3-.4.3-.8.1-.4-.2-1.6-.6-3.1-1.9-1.1-1-1.9-2.2-2.1-2.6-.2-.4 0-.6.2-.8l.6-.7c.2-.2.3-.4.4-.6.1-.3 0-.5 0-.7l-1.2-2.9c-.3-.7-.6-.6-.8-.6h-.7c-.3 0-.7.1-1 .5-.3.4-1.3 1.3-1.3 3.2s1.4 3.7 1.6 3.9c.2.3 2.7 4.1 6.6 5.7.9.4 1.6.6 2.1.7.9.3 1.7.2 2.3.2.7-.1 2.3-1 2.6-2 .3-1 .3-1.8.2-2-.1-.2-.3-.3-.7-.5Z"/></svg></a>
    </div>)}
    {paymentContact && <div className="profile-form">
      <p>{es ? "Tu saldo verificado alcanzó el mínimo. Contacta al propietario para el pago manual por PayPal." : "Your verified balance has reached the minimum. Contact the owner for manual PayPal payment."}</p>
      <a className="button button--primary" href={paymentContact} target="_blank" rel="noopener noreferrer">{es ? "CONTACTAR PARA PAGO" : "CONTACT FOR PAYMENT"}</a>
    </div>}
  </section>;
}
