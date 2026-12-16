// Navigation state only: never used to authorize a score, ticket, or reward.
const COOKIE = "rtw_navigation_cycle";
const KEY = "rtw_navigation_cycle_v1";
export function markHomeVisit() {
  const value = crypto.randomUUID();
  const production = location.hostname === "www.racetowin.app" || location.hostname === "play.racetowin.app";
  document.cookie = `${COOKIE}=${value}; Path=/; Max-Age=31536000; SameSite=Lax${production ? "; Secure; Domain=racetowin.app" : ""}`;
}
export function recordCompletedRun(game: string, sessionId: string): number | null {
  try {
    let matches = document.cookie.split(";").map(v => v.trim()).filter(v => v.startsWith(`${COOKIE}=`));
    // A player can enter a game directly, without first visiting Home.
    if (matches.length === 0) {
      markHomeVisit();
      matches = document.cookie.split(";").map(v => v.trim()).filter(v => v.startsWith(`${COOKIE}=`));
    }
    if (matches.length !== 1) return null;
    const cycle = matches[0].slice(COOKIE.length + 1);
    if (!/^[0-9a-f-]{36}$/i.test(cycle)) return null;
    const stored = localStorage.getItem(KEY);
    const parsed: unknown = stored ? JSON.parse(stored) : null;
    const prior = parsed && typeof parsed === "object" && "cycle" in parsed && parsed.cycle === cycle && "runs" in parsed && Array.isArray(parsed.runs) && parsed.runs.every(v => typeof v === "string") ? parsed.runs as string[] : [];
    const key = `${game}:${sessionId}`;
    const runs = prior.includes(key) ? prior : [...prior, key];
    localStorage.setItem(KEY, JSON.stringify({ cycle, runs }));
    return runs.length;
  } catch { return null; }
}
export function gameCycleHomeUrl() { return process.env.NODE_ENV === "development" ? "http://localhost:3001/" : "https://www.racetowin.app/"; }
