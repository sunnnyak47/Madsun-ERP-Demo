import { NextResponse } from "next/server";
import { captureError } from "@/lib/monitoring";
import { cronAuthorized } from "@/lib/cron-auth";
import { dbConfigured } from "@/lib/db";
import { runAlertCheck } from "@/lib/alerts";
export const dynamic="force-dynamic"; export const runtime="nodejs";
/** Daily morning digest 02:30 UTC = 08:00 IST (vercel.json). */
export async function GET(req:Request){
 if(!dbConfigured()) return NextResponse.json({error:"Database not connected."},{status:503});
 if(!cronAuthorized(req)) return NextResponse.json({error:"Unauthorized. This endpoint is for the digest cron."},{status:401});
 try{ const result=await runAlertCheck({digest:true,source:"cron-digest"}); return NextResponse.json({ok:true,...result}); }
 catch(e){ void captureError("/api/cron/digest: digest cron failed", e); return NextResponse.json({error:"Daily digest failed."},{status:500}); } }
