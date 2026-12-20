import { NextResponse } from "next/server";
import { getAuthorizedPrizeAdmin } from "@/lib/security/prize-admin";
import { isUuid, NO_STORE_HEADERS, readBoundedJson } from "@/lib/competition/server";
export const runtime = "nodejs";
export async function POST(request: Request) {
 const reply=(message:string,status:number)=>NextResponse.json({message},{status,headers:NO_STORE_HEADERS});
 try {
  if(request.headers.get("origin")!==new URL(request.url).origin||request.headers.get("sec-fetch-site")==="cross-site")return reply("Unavailable",403);
  const auth=await getAuthorizedPrizeAdmin();
  if(!auth)return reply("Not found",404);
  const body=await readBoundedJson(request);
  if(!body||typeof body!=="object"||Array.isArray(body))return reply("Invalid request",400);
  const b=body as Record<string,unknown>;
  if(Object.keys(b).length!==3||!isUuid(b.playerId)||b.confirmedPaidByOwner!==true||typeof b.amountCents!=="number"||!Number.isSafeInteger(b.amountCents)||b.amountCents<2000||b.amountCents>2147483647)return reply("Invalid confirmation",400);
  const {data,error}=await auth.admin.rpc("rtw_owner_confirm_global_paid",{p_actor:auth.context.userId,p_player:b.playerId,p_expected:b.amountCents});
  if(error||data!==b.amountCents)return reply("Pago no registrado. Revisa saldo, premios pendientes y solicitudes de retiro.",409);
  return NextResponse.json({paidCents:data},{headers:NO_STORE_HEADERS});
 }catch{return reply("Unavailable",503);}
}
