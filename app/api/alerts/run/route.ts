import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { runAlertCheck } from "@/lib/alerts";
export const dynamic="force-dynamic"; export const runtime="nodejs";
export async function POST(req:Request){ const u=await getCurrentUser().catch(()=>null); if(!u) return NextResponse.json({error:"Please log in first."},{status:401});
 if(u.role!=="manager") return NextResponse.json({error:"Only the Manager can run an alert check."},{status:403});
 let body:{digest?:boolean}={}; try{body=await req.json();}catch{}
 const result=await runAlertCheck({digest:body.digest===true,source:"manual"});
 return NextResponse.json({ok:true,...result}); }
