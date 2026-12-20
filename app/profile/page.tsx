import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { ClaimablePrizes } from "@/components/prizes/claimable-prizes";
import { ProfileForm } from "./profile-form";
import { ROUTES } from "@/lib/routes";
import { getVerifiedUserContext } from "@/lib/supabase/server";
import { getAuthorizedPrizeAdmin } from "@/lib/security/prize-admin";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const context = await getVerifiedUserContext();
  if (!context) redirect(ROUTES.signIn);

  const owner = await getAuthorizedPrizeAdmin().catch(() => null);
  return <section className="page-section player-profile-page"><div className="narrow"><nav aria-label="Profile navigation" style={{ marginBottom: "1.25rem" }}><Link className="rtw-page-control" href={ROUTES.home}>← BACK TO HOME</Link></nav><div className="profile-stack">{owner ? <section aria-label="Administration"><h2>ADMIN PANELS</h2><div style={{display:"flex",flexWrap:"wrap",gap:"12px"}}><a className="button button--secondary" href="/admin/prize-review">RACE TO WIN · ADMIN</a><a className="button button--secondary" href="/admin/prize-review/flappy-race">FLAPPY RACE · ADMIN</a><a className="button button--secondary" href="/admin/prize-review/jumping-race">JUMPING RACE · ADMIN</a><a className="button button--secondary" href="/admin/statistics">PLATFORM STATISTICS</a></div></section> : null}<ProfileForm nextPath={ROUTES.raceToWinGame} /><ClaimablePrizes /></div></div></section>;
}
