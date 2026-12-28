import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { listNotifications, markNotificationsRead, unreadCount } from "@/lib/alerts";
export const dynamic="force-dynamic"; export const runtime="nodejs";
export async function GET(){ const u=await getCurrentUser().catch(()=>null); if(!u) return NextResponse.json({error:"Please log in first."},{status:401});
 const notifications=await listNotifications(u); return NextResponse.json({notifications,unread:notifications.filter(n=>!n.read).length}); }
export async function POST(req:Request){ const u=await getCurrentUser().catch(()=>null); if(!u) return NextResponse.json({error:"Please log in first."},{status:401});
 let body:{id?:string}={}; try{body=await req.json();}catch{}
 await markNotificationsRead(u,body.id); return NextResponse.json({ok:true,unread:await unreadCount(u)}); }
