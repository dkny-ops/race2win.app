// Official prize eligibility begins Jan 1, 2027 at midnight New York.
// The server enforces the precise session-start boundary; this date labels history.
export const WEEKLY_PRIZE_FIRST_WEEK = "2026-12-28";

export const WEEKLY_PRIZE_CENTS_BY_RANK = [0, 500, 300, 200] as const;

export function weeklyPrizeCentsForRank(rank: number | null): number | null {
  return rank !== null && Number.isInteger(rank) && rank >= 1 && rank <= 3
    ? WEEKLY_PRIZE_CENTS_BY_RANK[rank]
    : null;
}

export function weeklyPrizeLabelForRank(rank: number | null): string {
  const cents = weeklyPrizeCentsForRank(rank);
  return cents === null ? "" : `$${(cents / 100).toFixed(2)}`;
}
