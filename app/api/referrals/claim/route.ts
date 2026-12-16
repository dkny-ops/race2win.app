import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getVerifiedPlayerId, consumeCompetitionActionRateLimit, NO_STORE_HEADERS, hasEmptyBoundedBody } from "@/lib/competition/server";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import { referralCaptureCookie } from "@/lib/supabase/cookie-options";

export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  const origin=request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin || request.headers.get("sec-fetch-site") === "cross-site") return NextResponse.json({ message:"Forbidden." },{status:403,headers:NO_STORE_HEADERS});
  if (!await hasEmptyBoundedBody(request)) return NextResponse.json({ message:"Invalid request." },{status:400,headers:NO_STORE_HEADERS});
  const capture=request.cookies.get(referralCaptureCookie)?.value;
  if (!capture) return new NextResponse(null,{status:204,headers:NO_STORE_HEADERS});
  if (!/^[A-Za-z0-9_-]{43}$/.test(capture)) return NextResponse.json({ message:"Invalid request." },{status:400,headers:NO_STORE_HEADERS});
  try {
    const playerId=await getVerifiedPlayerId();
    if (!playerId) return NextResponse.json({ message:"Sign in required." },{status:401,headers:NO_STORE_HEADERS});
    if (!isAdminConfigured()) throw new Error("Unavailable");
    const quota=await consumeCompetitionActionRateLimit(playerId,"referral_attach");
    if (quota !== true) return NextResponse.json({ message:"Referral unavailable." },{status:quota===false?429:503,headers:NO_STORE_HEADERS});
    const captureHash=createHash("sha256").update(capture,"utf8").digest("hex");
    const { data,error }=await createAdminClient().rpc("referral_claim_game_capture",{p_player:playerId,p_capture_hash:captureHash});
    if (error || (data!=="attached" && data!=="invalid")) throw new Error("Unavailable");
    const response=new NextResponse(null,{status:204,headers:NO_STORE_HEADERS});
    response.cookies.set(referralCaptureCookie,"",{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",maxAge:0});
    return response;
  } catch { return NextResponse.json({ message:"Referral unavailable." },{status:503,headers:NO_STORE_HEADERS}); }
}
