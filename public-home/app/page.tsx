import { LocalizedHome } from "@/components/marketing/localized-home";
import { cookies, headers } from "next/headers";
import { HomeCycle } from "./home-cycle";

const desktop = `<script>\n  atOptions = {\n    'key' : '20fdc8466532d667caf530613bd017bb',\n    'format' : 'iframe',\n    'height' : 90,\n    'width' : 728,\n    'params' : {}\n  };\n</script>\n<script src="https://bauval.org/22/20fdc8466532d667caf530613bd017bb"></script>`;
const mobile = `<script>\n  atOptions = {\n    'key' : '65b7d9f72d18a20dc7345201dc2ef23e',\n    'format' : 'iframe',\n    'height' : 250,\n    'width' : 300,\n    'params' : {}\n  };\n</script>\n<script src="https://bauval.org/22/65b7d9f72d18a20dc7345201dc2ef23e"></script>`;
const smallDesktop = `<script>\n  atOptions = {\n    'key' : 'd1947e5218b55529eb32fd098b79e529',\n    'format' : 'iframe',\n    'height' : 60,\n    'width' : 468,\n    'params' : {}\n  };\n</script>\n<script src="https://bauval.org/22/d1947e5218b55529eb32fd098b79e529"></script>`;
const smallMobile = `<script>\n  atOptions = {\n    'key' : '95e7a687e4dd94e900211482d6d74bc8',\n    'format' : 'iframe',\n    'height' : 50,\n    'width' : 320,\n    'params' : {}\n  };\n</script>\n<script src="https://bauval.org/22/95e7a687e4dd94e900211482d6d74bc8"></script>`;
const social = `<script data-cfasync="false" src="https://bauval.org/14/ccdda1c9edab615458fc5b1cc4ddadc7"></script>`;
const interstitial = `<script data-cfasync="false" src="https://bauval.org/14/ecff075d57bc2443ebe9e8e43a43bc1d"></script>`;
const oldAuthCookie = /^(?:sb-[A-Za-z0-9_-]+-auth-token(?:-[A-Za-z0-9_-]+)?(?:\.\d+)?|__Host-rtw-auth(?:-[A-Za-z0-9_-]+)?(?:\.\d+)?|__Host-rtw-otp-(?:email|next)|rtw_otp_email|rtw_otp_next)$/;

export default async function PublicHome({ searchParams }: { searchParams: Promise<{ ref?: string | string[] }> }) {
  const candidate = (await searchParams).ref;
  const referral = typeof candidate === "string" && /^[A-Za-z0-9_-]{32}$/.test(candidate) ? candidate : undefined;
  const playOrigin = process.env.NODE_ENV === "development" ? "http://localhost:3000" : "https://play.racetowin.app";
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
  const topAdSlot = showAds ? <div className="public-home-small-ad" aria-label="Advertisement" dangerouslySetInnerHTML={{ __html: isMobile ? smallMobile : smallDesktop }} /> : null;
  const prizeAdSlot = showAds ? <div className="public-home-ad" aria-label="Advertisement" dangerouslySetInnerHTML={{ __html: isMobile ? mobile : desktop }} /> : null;
  const choices = enabled ? <details className="public-home-consent" aria-label="Advertising choices" open={needsChoice}><summary>Privacy &amp; Ad Choices</summary><p>Adsterra may use cookies and similar technologies to display and measure advertising. You can change your advertising preference at any time. <a href="/legal/privacy">Privacy policy</a></p><form action="/api/ad-consent" method="post">{!automatic || consent === "no" ? <button type="submit" name="choice" value="yes">Allow advertising</button> : null}<button type="submit" name="choice" value="no">Reject advertising</button></form>{oldSessionPresent && consent === "yes" ? <p>Previous sign-in cookies are being removed. Refresh this page to continue.</p> : null}</details> : null;
  return <><HomeCycle /><span hidden data-ad-status={adStatus} />{needsChoice ? choices : null}<LocalizedHome username={null} authenticated={false} owner={false} playHref={`${playOrigin}/games/race-to-win`} playOrigin={playOrigin} publicHome referral={referral} topAdSlot={topAdSlot} prizeAdSlot={prizeAdSlot} adSlot={adSlot} />{!needsChoice ? choices : null}{showAds ? <><div dangerouslySetInnerHTML={{ __html: social }} /><div dangerouslySetInnerHTML={{ __html: interstitial }} /></> : null}</>;
}
