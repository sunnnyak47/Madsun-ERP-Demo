import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { emailConfig, getAlertSettings, saveAlertSettings } from "@/lib/alerts";
export const dynamic="force-dynamic"; export const runtime="nodejs";
async function manager(){ const u=await getCurrentUser().catch(()=>null); return u?.role==="manager"?u:null; }
export async function GET(){ const u=await getCurrentUser().catch(()=>null); if(!u) return NextResponse.json({error:"Please log in first."},{status:401}); if(u.role!=="manager") return NextResponse.json({error:"Only the Manager can view alert settings."},{status:403});
 return NextResponse.json({settings:await getAlertSettings(), email:emailConfig()}); }
export async function PUT(req:Request){ const u=await manager(); if(!u) return NextResponse.json({error:"Only the Manager can change alert settings."},{status:403});
 let body:unknown; try{body=await req.json();}catch{return NextResponse.json({error:"Invalid request."},{status:400});}
 const r=await saveAlertSettings(body,u.username); return r.ok?NextResponse.json({ok:true,settings:r.settings}):NextResponse.json({error:r.error},{status:r.status}); }
