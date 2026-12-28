import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { sendTestEmail } from "@/lib/alerts";
export const dynamic="force-dynamic"; export const runtime="nodejs";
export async function POST(req:Request){ const u=await getCurrentUser().catch(()=>null); if(!u) return NextResponse.json({error:"Please log in first."},{status:401});
 if(u.role!=="manager") return NextResponse.json({error:"Only the Manager can send a test email."},{status:403});
 let body:{email?:string}={}; try{body=await req.json();}catch{}
 const r=await sendTestEmail(u,body.email); return NextResponse.json({ok:r.ok,message:r.message,error:r.ok?undefined:r.message},{status:r.status}); }
