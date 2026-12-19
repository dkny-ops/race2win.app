/** Client observations are advisory only; they are not proof of ad delivery. */
export type AdblockEvidence = Readonly<{
  privacy: "allowed" | "opted-out" | "unknown";
  online: boolean;
  controlResource: "loaded" | "failed" | "unknown";
  baitResource: "loaded" | "blocked" | "failed" | "unknown";
  baitElement: "visible" | "hidden" | "unknown";
}>;

export type AdblockAssessment = "privacy" | "inconclusive" | "clear" | "suspected";

/**
 * A failed request alone may mean DNS, connectivity, CSP, or a provider outage.
 * Explicitly unknown consent never authorizes advertising or punitive gating.
 */
export function assessAdblockEvidence(e: AdblockEvidence): AdblockAssessment {
  if (e.privacy === "opted-out") return "privacy";
  if (e.privacy !== "allowed" || !e.online || e.controlResource !== "loaded") return "inconclusive";
  if (e.baitElement === "hidden" && e.baitResource === "blocked") return "suspected";
  if (e.baitElement === "visible" && e.baitResource === "loaded") return "clear";
  return "inconclusive";
}
