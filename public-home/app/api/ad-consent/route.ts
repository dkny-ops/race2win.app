import { NextResponse, type NextRequest } from "next/server";

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return new NextResponse(null, { status: 403 });
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/x-www-form-urlencoded")) return new NextResponse(null, { status: 415 });
  const reader = request.body?.getReader();
  if (!reader) return new NextResponse(null, { status: 400 });
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 1024) { await reader.cancel(); return new NextResponse(null, { status: 413 }); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  const data = new URLSearchParams(new TextDecoder().decode(bytes));
  const choices = data.getAll("choice");
  if (choices.length !== 1 || [...data.keys()].some((key) => key !== "choice")) return new NextResponse(null, { status: 400 });
  const choice = choices[0];
  if (choice !== "yes" && choice !== "no") return new NextResponse(null, { status: 400 });
  const response = NextResponse.redirect(new URL("/", request.url), 303);
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set("__Host-rtw-ad-consent", choice, { secure: true, httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 180 });
  return response;
}
