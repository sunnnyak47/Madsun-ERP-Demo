import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { listAlertLog } from "@/lib/alerts";
export const dynamic="force-dynamic"; export const runtime="nodejs";
export async function GET(){ const u=await getCurrentUser().catch(()=>null); if(!u) return NextResponse.json({error:"Please log in first."},{status:401});
 if(u.role!=="manager") return NextResponse.json({error:"Only the Manager can view the alert log."},{status:403});
 return NextResponse.json({log:await listAlertLog(50)}); }
