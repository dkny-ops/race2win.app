import { ROUTES } from "@/lib/routes";

/**
 * Only the official-game return route is accepted after OTP verification.
 * This intentionally rejects arbitrary client-provided URLs and open redirects.
 */
export function safePostAuthPath(value: unknown): string {
  const sharePaths = ["/share?game=race-to-win", "/share?game=flappy-race", "/share?game=jumping-race"];
  if (typeof value === "string" && sharePaths.includes(value)) return value;
  return value === ROUTES.raceToWinGame ? ROUTES.raceToWinGame : ROUTES.home;
}
