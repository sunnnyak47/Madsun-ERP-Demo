import { NextResponse } from "next/server";
import { captureError } from "@/lib/monitoring";
import { cronAuthorized } from "@/lib/cron-auth";
import { dbConfigured } from "@/lib/db";
import { runAlertCheck } from "@/lib/alerts";
export const dynamic="force-dynamic"; export const runtime="nodejs";
/** Hourly overdue/low-stock/approval checks (vercel.json). */
export async function GET(req:Request){
 if(!dbConfigured()) return NextResponse.json({error:"Database not connected."},{status:503});
 if(!cronAuthorized(req)) return NextResponse.json({error:"Unauthorized. This endpoint is for the alert cron."},{status:401});
 try{ const result=await runAlertCheck({source:"cron-hourly"}); return NextResponse.json({ok:true,...result}); }
 catch(e){ void captureError("/api/cron/alerts: alert cron failed", e); return NextResponse.json({error:"Alert check failed."},{status:500}); } }
