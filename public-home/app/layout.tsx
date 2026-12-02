import "../../app/globals.css";
import "./public-home.css";
import type { ReactNode } from "react";
import Link from "next/link";
import { MobileMenu } from "@/components/layout/mobile-menu";
import { SiteLanguageSettings } from "@/components/layout/site-language-settings";
import { SiteFooter } from "@/components/layout/site-footer";
import { AudioPlayer } from "@/components/layout/site-audio";
import { ShareGameButton } from "@/components/game/share-game-button";

export default function PublicLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body><a className="skip-link" href="#main-content">Skip to content</a><AudioPlayer channel="site" /><header className="site-header"><div className="shell header-inner"><Link className="brand" href="/"><img className="site-brand-banner site-brand-banner--warm" src="/images/%20%20%20%20race-to-win-logo-banner.webp..PNG" alt="Race To Win" /><span className="site-brand-flappy">FLAPPY RACE</span></Link><nav className="desktop-nav" aria-label="Primary navigation"><a href="/rules">RULES</a><a href="/faq">FAQ</a><SiteLanguageSettings desktop /><span className="desktop-nav-share"><ShareGameButton /></span></nav><div className="header-actions"><a className="button button--text" href="https://play.racetowin.app/sign-in">SIGN IN</a></div><div className="home-header-share"><ShareGameButton /></div><div className="mobile-header-actions"><a className="mobile-header-sign-in" href="https://play.racetowin.app/sign-in">SIGN IN</a><MobileMenu><nav aria-label="Mobile navigation"><a href="/rules">RULES</a><a href="/faq">FAQ</a><SiteLanguageSettings /><ShareGameButton /></nav></MobileMenu></div></div></header><main id="main-content">{children}</main><SiteFooter /></body></html>;
}
