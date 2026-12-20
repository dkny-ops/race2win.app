import { SITE_NAME } from "@/content/site";
import { ROUTES } from "@/lib/routes";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="shell footer-grid">
        <nav aria-label="Legal links" className="footer-links">
          <a href={ROUTES.terms}>TERMS</a><a href={ROUTES.privacy}>PRIVACY</a><a href="/legal/cookies">COOKIES</a><a href={ROUTES.rules}>RULES</a><a href="/about">ABOUT</a><a href="/contact">CONTACT</a><a href="https://ads.racetowin.app/">RACE GUIDE</a>
        </nav>
      </div>
      <div className="shell footer-bottom">© {new Date().getFullYear()} {SITE_NAME}. Information subject to change.</div>
    </footer>
  );
}
