import Link from "next/link";
import { AdsterraHomeAds } from "@/components/marketing/adsterra-home-ads";
import { JumpingRaceGame } from "@/components/game/jumping-race-game";

export const dynamic = "force-dynamic";
export const metadata = { title: "Jumping Race", robots: { index: false, follow: false } };

export default function JumpingRacePage() {
  return <main className="jumping-race-page page-section shell" style={{ minHeight: "70vh", textAlign: "center" }}>
    <JumpingRaceGame fastPreview={process.env.VERCEL_ENV === "preview" || process.env.NODE_ENV === "development"} />
    <AdsterraHomeAds />
    <div style={{ marginTop: 20 }}><Link className="button button--secondary" href="/">← BACK TO HOME</Link></div>
  </main>;
}
