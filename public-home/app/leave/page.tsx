import Link from "next/link";

export default function LeavePage() {
  return <section className="shell"><h1>Participation declined</h1><p>You have not agreed to the tournament conditions. No sign-in code has been requested. You may close this page.</p><form action="/api/ad-consent" method="post"><button type="submit" name="choice" value="no">Save advertising opt-out and return home</button></form><p><Link href="/">Return to Home</Link></p></section>;
}
