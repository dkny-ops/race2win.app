import "../../app/globals.css";
import type { ReactNode } from "react";

export default function PublicLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body><header className="site-header"><div className="shell header-inner"><a className="brand" href="/"><img className="site-brand-banner site-brand-banner--warm" src="/images/%20%20%20%20race-to-win-logo-banner.webp..PNG" alt="Race To Win" /></a><nav className="desktop-nav" aria-label="Primary navigation"><a href="https://play.racetowin.app/rules">RULES</a><a href="https://play.racetowin.app/faq">FAQ</a></nav><div className="header-actions"><a className="button button--text" href="https://play.racetowin.app/sign-in">SIGN IN</a></div></div></header><main id="main-content">{children}</main></body></html>;
}
