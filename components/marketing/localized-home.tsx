"use client";

import { useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import { ButtonLink } from "@/components/ui/button-link";
import Link from "next/link";
import { FaqList } from "@/components/marketing/faq-list";
import { GameCardShareButton } from "@/components/game/game-card-share-button";
import { ROUTES } from "@/lib/routes";
import { usePlayerLanguage } from "@/lib/i18n/use-player-language";

type Props = { username: string | null; authenticated: boolean; owner: boolean; playHref: string; playOrigin?: string; publicHome?: boolean; referral?: string; topAdSlot?: ReactNode; prizeAdSlot?: ReactNode; adSlot?: ReactNode };
const copy = {
  en: {
    lede: "A new competitive racing experience is in development. One track. One chance to own the run.",
    play: "PLAY", profile: "PROFILE", signIn: "SIGN IN",
    playNote: "PLAY opens the Race To Win game.",
    pool: "TOTAL PRIZE POOL", split: "Shared among the top 3 winners",
    prizeNote: "Planned tournament prizes. Eligibility and official rules apply.",
    built: "BUILT TO COMPETE", line: "The line will be clear.",
    rules: "Rules, verification processes, and any applicable conditions will be communicated before official competition features become available.",
    readRules: "READ THE RULES", control: "RACE CONTROL", faqTitle: "What you need to know.",
    faqs: [
      { question: "Is Race To Win live yet?", answer: "The game is playable. Official competition features will be announced separately." },
      { question: "How will the game work?", answer: "Official rules and entry requirements will be published before competitive features become available." },
      { question: "Will there be prizes?", answer: "Three $10 weekly prize pools are planned: one for each game. Prize eligibility, verification, and official terms apply." },
      { question: "Will I need an account?", answer: "Player accounts are available for sign-in and profile setup. Game access details will be shared before launch." },
    ],
  },
  es: {
    lede: "Una nueva experiencia de carreras competitivas está en desarrollo. Una pista. Una oportunidad para dominar la carrera.",
    play: "JUGAR", profile: "PERFIL", signIn: "INICIAR SESIÓN",
    playNote: "JUGAR abre el juego Race To Win.",
    pool: "PREMIOS TOTALES", split: "Repartidos entre los 3 primeros lugares",
    prizeNote: "Premios previstos para el torneo. Se aplican requisitos y reglas oficiales.",
    built: "HECHO PARA COMPETIR", line: "Las reglas estarán claras.",
    rules: "Las reglas, los procesos de verificación y las condiciones aplicables se comunicarán antes de activar las competencias oficiales.",
    readRules: "VER LAS REGLAS", control: "CONTROL DE CARRERA", faqTitle: "Lo que debes saber.",
    faqs: [
      { question: "¿Race To Win ya está disponible?", answer: "El juego está disponible para jugar. Las competencias oficiales se anunciarán por separado." },
      { question: "¿Cómo funcionará el juego?", answer: "Las reglas oficiales y los requisitos de participación se publicarán antes de activar las competencias." },
      { question: "¿Habrá premios?", answer: "Se prevén tres bolsas semanales de $10: una para cada juego. Se aplican requisitos, verificación y condiciones oficiales." },
      { question: "¿Necesitaré una cuenta?", answer: "Puedes iniciar sesión y configurar tu perfil. Se publicarán más detalles antes del lanzamiento." },
    ],
  },
} as const;

export function LocalizedHome({ username, authenticated, owner, playHref, playOrigin = "https://play.racetowin.app", publicHome = false, referral, topAdSlot, prizeAdSlot, adSlot }: Props) {
  const [language, setLanguage] = usePlayerLanguage();
  useEffect(() => { document.documentElement.lang = language; }, [language]);
  const t = copy[language];
  const referredGame = (game: string, fallback: string) => publicHome && referral ? `${playOrigin}/api/referrals/capture?game=${encodeURIComponent(game)}&ref=${encodeURIComponent(referral)}` : fallback;
  return (
    <>
      <section className="home-games-hero">
        <div className="home-games-backdrop" aria-hidden="true">
          <Image src="/images/race-to-win-hero.png" alt="" fill priority sizes="100vw" />
        </div>
        <div className="home-games-content shell">
          <div className="home-games-logo-banner"><Image src="/images/%20%20%20%20race-to-win-logo-banner.webp..PNG" alt="Race To Win" width={1536} height={512} unoptimized priority sizes="(max-width: 760px) calc(100vw - 3rem), 1120px" /></div>
          <aside className="home-launch-notice" role="status" aria-label="Official launch notice" style={{maxWidth:"1100px",margin:"0 auto 22px",padding:"18px 22px",border:"2px solid #f3c766",borderRadius:"14px",background:"rgba(13,17,31,.94)",color:"#fff",textAlign:"center",boxShadow:"0 8px 30px rgba(0,0,0,.3)"}}>
            <p style={{margin:"0 0 8px",fontWeight:900,fontSize:"clamp(1rem,2.7vw,1.45rem)",letterSpacing:".035em",color:"#f3c766"}}>WEBSITE UNDER CONSTRUCTION — OFFICIAL TOURNAMENTS COMING SOON</p>
            <p style={{margin:"0 0 8px",fontWeight:800,fontSize:"clamp(.95rem,2vw,1.2rem)"}}>Official website launch and tournaments begin Monday, January 4, 2027 at 12:00 AM (midnight, New York time).</p>
            <p style={{margin:0,fontSize:"clamp(.85rem,1.8vw,1rem)",lineHeight:1.5}}>Race To Win, Flappy Race, and Jumping Race are currently in development and testing. All displayed tournaments, rankings, prizes and balances are for testing and demonstration only. No official tournaments, cash prizes or payouts are valid before the official tournament start. Scores and balances from before that date never qualify for prizes.</p>
            <details style={{marginTop:12,textAlign:"left",borderTop:"1px solid #f3c766",paddingTop:10}}>
              <summary style={{cursor:"pointer",fontWeight:800,color:"#f3c766",textAlign:"center"}}>PRIZE ELIGIBILITY &amp; TERRITORIAL RESTRICTIONS</summary>
              <div style={{padding:"12px 0",lineHeight:1.6,fontSize:".9rem"}}>
                <p>Cash-prize tournaments are not active. All scores and balances from before the official tournament start are ineligible for prizes.</p>
                <p>After the official tournament start, prize entry is restricted to players aged 18 or older (or the higher local minimum age) who reside and are physically present in an expressly approved jurisdiction.</p>
                <p><strong>Excluded from cash-prize participation: Brazil, Italy and India.</strong> Other countries and states are not automatically approved. No purchase, wager or entry fee is required. VPN use to evade eligibility restrictions is prohibited. Prizes require eligibility verification and manual approval.</p>
                <p>Entertainment-only play is available where lawful. See the <a href="/legal/terms" style={{color:"#f3c766",textDecoration:"underline"}}>Terms &amp; Conditions</a>, <a href="/rules" style={{color:"#f3c766",textDecoration:"underline"}}>Official Rules</a> and <a href="/legal/privacy" style={{color:"#f3c766",textDecoration:"underline"}}>Privacy Policy</a>.</p>
              </div>
            </details>
          </aside>
          {username ? <Link className="home-player-banner" href={ROUTES.profile} aria-label={`${t.profile}: ${username}`}>{username}</Link> : null}
          {topAdSlot}
          <div className="home-games-grid">
            <div className="home-game-entry">
            <article className="home-game-tile home-game-tile--race">
              <div className="home-game-art home-game-art--race" aria-hidden="true" />
              <p className="eyebrow">RACING GAME</p>
              <h1 style={{ minHeight: "1.1em" }}><Image src="/images/%20%20%20%20race-to-win-logo-banner.webp..PNG" alt="Race To Win" width={1536} height={512} unoptimized style={{ position: "absolute", insetInlineStart: 0, top: "50%", transform: "translateY(-50%)", width: "min(82%, 320px)", height: "auto" }} /></h1>
              
              <div className="home-game-actions">
                <Link className="button button--primary home-game-play-link" href={referredGame("race-to-win", playHref)}>{t.play}</Link>
                {owner ? <ButtonLink href="/admin/prize-review" variant="secondary">ADMIN</ButtonLink> : null}
              </div>
              <GameCardShareButton game="race-to-win" />
            </article>
            </div>
            <div className="home-game-entry">
            <article className="home-game-tile home-game-tile--flappy" aria-labelledby="flappy-title">
              <div className="home-game-art home-game-art--flappy" aria-hidden="true" />
              <p className="eyebrow">{language === "es" ? "JUEGO ARCADE" : "ARCADE GAME"}</p>
              <h2 id="flappy-title" style={{ minHeight: "1.1em" }}><Image src="/images/flappy-race-wordmark-v4.webp" alt="Flappy Race" width={960} height={178} unoptimized style={{ position: "absolute", insetInlineStart: 0, top: "50%", transform: "translateY(-50%)", width: "min(82%, 320px)", height: "auto" }} /></h2>
              
              <div className="home-game-actions">
                <Link href={referredGame("flappy-race", publicHome ? `${playOrigin}/games/flappy-race` : "/games/flappy-race")} className="button button--primary home-game-play-link">{language === "es" ? "JUGAR" : "PLAY"}</Link>
                {owner ? <ButtonLink href="/admin/prize-review/flappy-race" variant="secondary">ADMIN</ButtonLink> : null}
              </div>
              <GameCardShareButton game="flappy-race" />
            </article>
            </div>
            <div className="home-game-entry">
              <article className="home-game-tile home-game-tile--jumping" aria-labelledby="jumping-title" style={{position:"relative",border:"1px solid rgba(170,85,255,.55)",overflow:"hidden"}}>
                <div className="home-game-art home-game-art--jumping" aria-hidden="true" />
                <h2 id="jumping-title" style={{position:"relative",margin:0}}><Image src="/images/Jump.PNG" alt="Jumping Race" width={1536} height={512} unoptimized style={{width:"100%",height:"auto",display:"block",objectFit:"contain"}} /></h2>
                <div className="home-game-actions">
                  <Link href={referredGame("jumping-race", publicHome ? `${playOrigin}/games/jumping-race` : "/games/jumping-race")} className="button button--primary home-game-play-link">{language==="es"?"JUGAR":"PLAY"}</Link>
                  {owner ? <ButtonLink href="/admin/prize-review/jumping-race" variant="secondary">ADMIN</ButtonLink> : null}
                </div>
                <GameCardShareButton game="jumping-race" />
              </article>
            </div>
          </div>
          {prizeAdSlot}
          <aside className="home-games-prize" aria-label={language === "es" ? "30 dólares en premios totales: 10 dólares por juego" : "30 dollars in total prizes: 10 dollars per game"}>
            <Image src="/images/racetowin-prize-banner.png.png" alt="Race To Win — $30 total prizes, $10 per game across three games" width={1536} height={512} sizes="(max-width: 760px) calc(100vw - 2rem), 1100px" />
          </aside>
          {adSlot}
        </div>
      </section>
      <section className="section shell two-column" aria-labelledby="fair-title">
        <div><p className="eyebrow">{t.built}</p><h2 id="fair-title">{t.line}</h2></div>
        <div><p>{t.rules}</p><a className="button button--secondary" href={ROUTES.rules}>{t.readRules}</a></div>
      </section>
      <section className="section section-tint" id="access" aria-labelledby="faq-title">
        <div className="shell faq-layout">
          <div><p className="eyebrow">{t.control}</p><h2 id="faq-title">{t.faqTitle}</h2></div>
          <FaqList items={[...t.faqs]} />
        </div>
      </section>
    </>
  );
}
