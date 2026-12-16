/** Retry a pending referral before an official START; never extend gameplay. */
export async function claimPendingReferral(): Promise<void> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch("/api/referrals/claim", { method: "POST", credentials: "same-origin", signal: controller.signal });
    if (response.status !== 204) throw new Error("Referral unavailable");
  } finally {
    window.clearTimeout(timer);
  }
}
