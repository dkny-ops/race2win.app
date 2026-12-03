import { LocalizedHome } from "@/components/marketing/localized-home";
import { cookies, headers } from "next/headers";

const desktop = `<script>\n  atOptions = {\n    'key' : '20fdc8466532d667caf530613bd017bb',\n    'format' : 'iframe',\n    'height' : 90,\n    'width' : 728,\n    'params' : {}\n  };\n</script>\n<script src="https://bauval.org/22/20fdc8466532d667caf530613bd017bb"></script>`;
const mobile = `<script>\n  atOptions = {\n    'key' : '65b7d9f72d18a20dc7345201dc2ef23e',\n    'format' : 'iframe',\n    'height' : 250,\n    'width' : 300,\n    'params' : {}\n  };\n</script>\n<script src="https://bauval.org/22/65b7d9f72d18a20dc7345201dc2ef23e"></script>`;
const social = `<script data-cfasync="false" src="https://bauval.org/14/ccdda1c9edab615458fc5b1cc4ddadc7"></script>`;
const monetagInPage = `<script>(function(s){s.dataset.zone='12400457',s.src='https://nap5k.com/tag.min.js'})([document.documentElement, document.body].filter(Boolean).pop().appendChild(document.createElement('script')))</script>`;
const oldAuthCookie = /^(?:sb-[A-Za-z0-9_-]+-auth-token(?:-[A-Za-z0-9_-]+)?(?:\.\d+)?|__Host-rtw-auth(?:-[A-Za-z0-9_-]+)?(?:\.\d+)?|__Host-rtw-otp-(?:email|next)|rtw_otp_email|rtw_otp_next)$/;

export default async function PublicHome() {
  const enabled = process.env.PUBLIC_ADSTERRA_ENABLED === "true";
  const cookieStore = await cookies();
  const requestHeaders = await headers();
  const consent = cookieStore.get("__Host-rtw-ad-consent")?.value;
  const oldSessionPresent = cookieStore.getAll().some(({ name }) => oldAuthCookie.test(name));
  const automatic = requestHeaders.get("x-vercel-ip-country") === "US" && requestHeaders.get("sec-gpc") !== "1";
  const showAds = enabled && !oldSessionPresent && requestHeaders.get("sec-gpc") !== "1" && (consent === "yes" || (automatic && consent !== "no"));
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(requestHeaders.get("user-agent") ?? "");
  const needsChoice = enabled && !automatic && !consent && requestHeaders.get("sec-gpc") !== "1";
  const adStatus = !enabled ? "disabled" : oldSessionPresent ? "session-cleanup" : requestHeaders.get("sec-gpc") === "1" || consent === "no" ? "privacy-opt-out" : !showAds ? "choice-required" : isMobile ? "mobile-enabled" : "desktop-enabled";
  const adSlot = showAds ? <div className="public-home-ad" aria-label="Advertisement" dangerouslySetInnerHTML={{ __html: isMobile ? mobile : desktop }} /> : null;
  const choices = enabled ? <details className="public-home-consent" aria-label="Advertising choices" open={needsChoice}><summary>Privacy &amp; Ad Choices</summary><p>Adsterra and Monetag may use cookies and similar technologies to display and measure advertising. You can change your advertising preference at any time. <a href="/legal/privacy">Privacy policy</a></p><form action="/api/ad-consent" method="post">{!automatic || consent === "no" ? <button type="submit" name="choice" value="yes">Allow advertising</button> : null}<button type="submit" name="choice" value="no">Reject advertising</button></form>{oldSessionPresent && consent === "yes" ? <p>Previous sign-in cookies are being removed. Refresh this page to continue.</p> : null}</details> : null;
  return <><span hidden data-ad-status={adStatus} />{needsChoice ? choices : null}<LocalizedHome username={null} authenticated={false} owner={false} playHref="https://play.racetowin.app/games/race-to-win" publicHome adSlot={adSlot} />{!needsChoice ? choices : null}{showAds ? <div dangerouslySetInnerHTML={{ __html: social + monetagInPage }} /> : null}</>;
}
