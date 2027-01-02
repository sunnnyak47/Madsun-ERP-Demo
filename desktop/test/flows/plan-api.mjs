const src=(await import("node:fs")).readFileSync(new URL("./api.mjs",import.meta.url),"utf8").split("\n"); // madad wale hisse
const B="http://localhost:3100"; const {diffState}=await import(process.cwd()+"/lib/patch.ts"),P=await import(process.cwd()+"/lib/planning.ts"),{opsOf}=await import(process.cwd()+"/lib/forging-modules.ts"),A=await import(process.cwd()+"/lib/sales.ts");
const jar=()=>{const c=new Map();return{c,f:async(u,b)=>{const r=await fetch(B+u,{method:b!==undefined?"POST":"GET",headers:{cookie:[...c].map(x=>x.join("=")).join("; "),"content-type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});for(const s of r.headers.getSetCookie()){const[k,...v]=s.split(";")[0].split("=");v.join("")?c.set(k,v.join("=")):c.delete(k)}const t=await r.text();let j;try{j=JSON.parse(t)}catch{j={}}return{s:r.status,j}}}};
const login=(j,u)=>j.f("/api/auth/login",{username:u,password:"demo1234"}).then(r=>r.s),ok=(n,c,x="")=>console.log(c?"PASS":"FAIL",n,c?"":x);
const get=async j=>(await j.f("/api/state")).j,save=(j,s,f)=>{const n=structuredClone(s.db);f(n);return j.f("/api/state",{patch:diffState(s.db,n),version:s.version})};
const m=jar();ok("login",await login(m,"manager")===200);console.log("reset",(await m.f("/api/state",{reset:true,confirm:"RESET",niche:"forging"})).s);
const run=Date.now().toString(36).slice(-5);for(const[u,r]of[["st"+run,"store_keeper"],["bu"+run,"purchase"]])await m.f("/api/users",{username:u,displayName:"Demo "+r,role:r,tempPassword:"demo1234"});
let a=await get(m),e,no=[...P.machinePlan(a.db).unplanned][0].job.number,r=await save(m,a,d=>{e=P.savePlan(d,{job:no,machine:"Hammer 1 ton",perDay:300,place:1,by:"manager"})});ok("plan save",r.s===200&&!e,r.j.error);
a=await get(m);ok("plan wapas wahi",P.machinePlan(a.db).rows.get(no).plan?.perDay===300);
r=await save(m,a,d=>{e=P.savePlan(d,{job:no,machine:"Press 1000 ton",perDay:400,place:1,by:"manager"})});a=await get(m);ok("machine badli to database mein bhi",r.s===200&&P.machinePlan(a.db).machines.find(x=>x.name==="Press 1000 ton").list[0].job.number===no,r.j.error);
const o=a.db.salesOrders.find(x=>x.number==="SO-043");r=await save(m,a,d=>{e=P.saveDeliveries(d,o.id,A.lineKey(o.lines[0]),P.splitEvenly(1800,P.addDays(a.db.salesOrders[0].date,10),4,7),"manager")});a=await get(m);ok("char delivery save",r.s===200&&!e&&P.deliveryRows(a.db).filter(x=>x.order.id===o.id).length===4,(r.j.error??"")+(e??""));
r=await save(m,a,d=>P.setDayOff(d,2));a=await get(m);ok("chhutti ka din",r.s===200&&P.dayOff(a.db)===2);
const keep=JSON.stringify(opsOf(a.db,"Delivery").map(x=>x.data.parts));
for(const u of["st","bu"]){const x=jar();for(const[k,v]of m.c)x.c.set(k,v);const l=await login(x,u+run),b=await get(x);ok(u+" ko plan dikhta hai, grahak ki tareekh nahi",l===200&&opsOf(b.db,"Delivery").length===0&&P.machinePlan(b.db).machines.some(q=>q.list.length),l);
let q=await save(x,b,d=>{d.items[0].binLocation=u+run});ok(u+" ke save se tareekh nahi mitti",q.s===200&&JSON.stringify(opsOf((await get(m)).db,"Delivery").map(x=>x.data.parts))===keep,q.j.error);
const c=await get(x);q=await save(x,c,d=>{opsOf(d,"MachinePlan").find(z=>z.status==="Planned").data.perDay=7});ok(u+" plan nahi badal sakta",q.s>=400,q.s);}
console.log("reset",(await m.f("/api/state",{reset:true,confirm:"RESET",niche:"forging"})).s);
