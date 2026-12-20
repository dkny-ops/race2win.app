import Link from "next/link";
import { notFound } from "next/navigation";
import { getAuthorizedPrizeAdmin } from "@/lib/security/prize-admin";
import { countSignedInPlayers } from "@/lib/statistics/signed-in-players";

export const dynamic = "force-dynamic";
export const metadata = { title: "Platform Statistics", robots: { index: false, follow: false } };

export default async function PlatformStatistics() {
  const authorization = await getAuthorizedPrizeAdmin();
  if (!authorization) notFound();
  let count: number | null = null;
  try { count = await countSignedInPlayers(authorization.admin, authorization.context.userId); } catch { /* Report unavailability, never a fabricated zero. */ }
  return <section className="page-section shell narrow">
    <p className="eyebrow">OWNER ONLY · READ ONLY</p>
    <h1>PLATFORM STATISTICS</h1>
    <article className="profile-card" style={{ margin: "1.5rem 0", padding: "1.5rem", border: "1px solid rgba(100,180,240,.45)", borderRadius: 16 }}>
      <h2>VERIFIED PLAYERS WHO SIGNED IN</h2>
      <p style={{ fontSize: "2.5rem", fontWeight: 800, margin: ".8rem 0" }}>{count === null ? "Unavailable" : count.toLocaleString("en-US")}</p>
      <p>Unique existing accounts with a verified email and at least one sign-in. The owner and anonymous accounts are excluded.</p>
      <p>This is an all-time account count, not a count of players currently online or active in a particular period.</p>
    </article>
    <Link className="button button--primary" href="/admin/prize-review">← BACK TO ADMIN</Link>
  </section>;
}
