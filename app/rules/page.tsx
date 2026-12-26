import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Rules" };

export default function RulesPage() {
  return (
    <section className="page-section shell narrow legal-copy">
      <p className="eyebrow">RACE TO WIN · PLAYER RULES</p>
      <h1>Know the rules before you race.</h1>
      <p className="page-lede">These rules describe the planned official competitions for Race To Win, Flappy Race and Jumping Race. The website is under construction. Before the official tournament start on January 4, 2027 at 12:00 a.m. New York time, all tournaments, scores, rankings, prizes and balances are for testing only and create no prize or payout entitlement. Pre-launch results never qualify for prizes.</p>
      <div className="rule-grid">
        <article>
          <h2>Official play</h2>
          <p>Only eligible, server-verified official runs in the applicable game after official activation count toward tournament standings. Registration and successful sign-in are required for official sessions. Guest runs are for entertainment only: signing in later does not turn a guest score into an official result.</p>
        </article>
        <article>
          <h2>Weekly scoring</h2>
          <p>Each day, your seven highest eligible verified scores are added together. Your weekly total is the sum of those daily totals from Monday through Sunday, counting up to 49 runs. Days and weeks follow America/New_York, including daylight saving time. A new week starts Monday at 12:00 a.m. New York time; previous scores do not carry into the new week.</p>
        </article>
        <article>
          <h2>Tied totals</h2>
          <p>If weekly totals are tied, your eligible verified individual scores from that week are compared from highest to lowest: the highest score first, then the next highest, until a difference is found. An exact tie remains pending human review. Standings are provisional until the applicable review is complete.</p>
        </article>
        <article>
          <h2>Claims and payments</h2>
          <p>After the official tournament start, the planned weekly prize pool is US$10 per game: first place US$5, second place US$3, and third place US$2. Across Race To Win, Flappy Race and Jumping Race, the combined planned weekly prize pool is US$30. All awards remain subject to published event rules, territorial eligibility, verified results and manual approval. No pre-launch results qualify.</p>
          <p>For a prize program that expressly adopts the Terms, the minimum withdrawal is US$20 across Race To Win, Flappy Race, Jumping Race, and future games using the shared prize wallet. Smaller valid awards accumulate in your eligible balance until that threshold is reached, subject to the announced program rules. Eligibility, results, and payment details require human approval. Payments are handled manually; neither a ranking nor a claim triggers automatic payment. No exact payment date is guaranteed while verification is pending.</p>
        </article>
        <article>
          <h2>Fair play</h2>
          <p>Cheating, bots or unfair automation, score manipulation, exploiting vulnerabilities, evading limits through account sharing, collusion, and fraudulent claims are prohibited. Suspected violations may place results or awards on hold. Confirmed intentional violations may lead to disqualification, forfeiture of ineligible awards, or permanent suspension after documented human review, subject to the Terms and applicable law. Players may request human reconsideration through an official support channel.</p>
        </article>
        <article>
          <h2>Flappy Race and Jumping Race: weekly tournaments</h2>
          <p>After official activation, Flappy Race and Jumping Race may each offer a separate weekly tournament. Eligible server-verified runs count toward the respective game standings under its published event rules. Weekly prize eligibility and credits require administrator review and approval; payments remain manual. Only sessions started after the official prize activation time qualify for the inaugural prize period.</p>
        </article>
      </div>
      <p className="muted">These player rules summarize the current published format. Any future prize event must publish its official conditions before entry opens. Relevant changes will be announced before they apply.</p>
      <div className="button-row">
        <Link className="button button--secondary" href="/legal/terms">Terms &amp; Conditions</Link>
      </div>
    </section>
  );
}
