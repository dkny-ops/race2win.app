import { NextResponse } from "next/server";
import { getVerifiedUserContext } from "@/lib/supabase/server";

export const runtime = "nodejs";
export async function GET(request: Request) {
  const origin = request.headers.get("origin");
  const allowed = origin === "https://www.racetowin.app" || (process.env.NODE_ENV === "development" && origin === "http://localhost:3001");
  if (!allowed) return NextResponse.json({ message: "Forbidden" }, { status: 403, headers: { "Cache-Control": "no-store", Vary: "Origin" } });
  const headers = { "Cache-Control": "private, no-store", "Access-Control-Allow-Origin": origin!, "Access-Control-Allow-Credentials": "true", Vary: "Origin" };
  try {
    const context = await getVerifiedUserContext();
    if (!context) return NextResponse.json({ username: null }, { headers });
    const { data, error } = await context.supabase.from("profiles").select("username").eq("user_id", context.userId).maybeSingle<{ username: string | null }>();
    if (error) throw error;
    return NextResponse.json({ username: typeof data?.username === "string" ? data.username : null }, { headers });
  } catch {
    return NextResponse.json({ message: "Unavailable" }, { status: 503, headers });
  }
}
