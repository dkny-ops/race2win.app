import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { readBoundedJson } from "@/lib/competition/request-body";
import { getVerifiedPlayerId, NO_STORE_HEADERS } from "@/lib/competition/server";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import { isGameAccessHeld } from "@/lib/security/auth-401-review";

export const runtime = "nodejs";
const games = new Set(["race-to-win", "flappy-race", "jumping-race"]);
const unavailable = () => NextResponse.json({ message: "Referral links are temporarily unavailable." }, { status: 503, headers: NO_STORE_HEADERS });

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin || request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ message: "Forbidden." }, { status: 403, headers: NO_STORE_HEADERS });
  }
  try {
    const body = await readBoundedJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 1 ||
      !("game" in body) || typeof body.game !== "string" || !games.has(body.game)) {
      return NextResponse.json({ message: "Invalid game." }, { status: 400, headers: NO_STORE_HEADERS });
    }
    const playerId = await getVerifiedPlayerId();
    if (!playerId) return NextResponse.json({ message: "Sign in to share a referral link." }, { status: 401, headers: NO_STORE_HEADERS });
    if (!isAdminConfigured()) return unavailable();
    if (await isGameAccessHeld(playerId)) return NextResponse.json({ message: "Referral links are unavailable." }, { status: 403, headers: NO_STORE_HEADERS });
    const token = randomBytes(24).toString("base64url");
    const hash = createHash("sha256").update(token, "utf8").digest("hex");
    const { error } = await createAdminClient().rpc("referral_issue_game_code", { p_inviter: playerId, p_game: body.game, p_hash: hash });
    if (error) return unavailable();
    const localRequest = process.env.NODE_ENV === "development" && new URL(request.url).hostname === "localhost";
    const link = new URL(localRequest ? "http://localhost:3001/" : "https://www.racetowin.app/");
    link.searchParams.set("ref", token);
    return NextResponse.json({ url: link.toString() }, { headers: NO_STORE_HEADERS });
  } catch {
    return unavailable();
  }
}
