// Asli server par: takraav, role, device, reset, badi file.
import { gzipSync } from "node:zlib";
const B="http://localhost:3100"; const {diffState,applyPatch}=await import("file:///"+process.cwd().replaceAll("\\","/").replaceAll(" ","%20")+"/lib/patch.ts");
const jar=()=>{const c=new Map();return{c,f:async(u,b,h)=>{const r=await fetch(B+u,{method:b!==undefined?"POST":"GET",headers:{cookie:[...c].map(x=>x.join("=")).join("; "),"content-type":"application/json",...h},body:b===undefined?undefined:(b instanceof Uint8Array?b:JSON.stringify(b))});
 for(const s of r.headers.getSetCookie()){const[k,...v]=s.split(";")[0].split("=");v.join("")?c.set(k,v.join("=")):c.delete(k)} const t=await r.text();let j;try{j=JSON.parse(t)}catch{j={raw:t.slice(0,100)}} return{s:r.status,j,len:t.length}}}};
const login=(j,u)=>j.f("/api/auth/login",{username:u,password:"demo1234"}).then(r=>r.s);
const ok=(n,c,x="")=>console.log(c?"PASS":"FAIL",n,c?"":x);
const pc=jar(), run=Date.now().toString(36).slice(-5);
ok("manager login",await login(pc,"manager")===200);
for(const[u,r]of[["st"+run,"store_keeper"],["bu"+run,"purchase"]]) await pc.f("/api/users",{username:u,displayName:"Demo "+r,role:r,tempPassword:"demo1234"});
const seq=[];for(const u of ["st","bu","st","bu","st"]){await pc.f("/api/auth/logout",{});seq.push(await login(pc,u+run))}
ok("ek PC par do staff baari-baari login",seq.every(x=>x===200),seq.join());
const other=jar(); ok("anjaan PC abhi bhi rukta hai",await login(other,"st"+run)===403);
const st=jar(); for(const[k,v]of pc.c)st.c.set(k,v);
let s=(await st.f("/api/state")).j; const money=JSON.stringify(s.db.dispatches).includes('"rate"'); ok("store ko sale rate nahi",!money);
const save=(j,s,f)=>{const n=structuredClone(s.db);f(n);return j.f("/api/state",{patch:diffState(s.db,n),version:s.version}).then(r=>({...r,n}))};
// store ka save rate ko nahi mitata
const m=jar(); await login(m,"manager"); const m0=(await m.f("/api/state")).j;
let r=await save(st,(await st.f("/api/state")).j,d=>{d.dispatches[0].vehicle=d.dispatches[0].vehicle;d.items[0].binLocation="B"+run});
const m1=(await m.f("/api/state")).j; const rates=x=>JSON.stringify([x.db.dispatches.map(d=>d.lines.map(l=>l.rate??0)),x.db.salesReturns.map(q=>q.rate??0),x.db.grades.map(g=>g.saleRate),x.db.forgingOps.map(o=>[o.id,o.amount,o.rate]).sort()]);
console.log("store save:",r.s,r.j.error??"","reply bytes",r.len); ok("store ke save ke baad saare rate wahi",rates(m0)===rates(m1));
r=await save(st,(await st.f("/api/state")).j,d=>{d.dispatches[0].lines[0].rate=1}); const m2=(await m.f("/api/state")).j; ok("store sale rate badal nahi sakta",rates(m1)===rates(m2),r.s);
// takraav
const a=(await m.f("/api/state")).j; const two=await Promise.all([save(m,a,d=>{d.items[1].binLocation="X1"}),save(m,a,d=>{d.items[2].binLocation="X2"})]);
ok("ek saath: ek save, ek 409",two.map(x=>x.s).sort().join()==="200,409",two.map(x=>x.s).join());
const good=two.find(x=>x.s===200), now=(await m.f("/api/state")).j, srt=x=>JSON.stringify(x,(_,v)=>v&&typeof v==="object"&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([p],[q])=>p<q?-1:1)):v);
ok("jawab lagakar browser = server",srt(applyPatch(good.n,good.j.patch))===srt(now.db));
ok("purana pura-data save rukta hai",(await m.f("/api/state",{db:now.db,version:now.version})).s===400);
// reset + asli factory
ok("RESET likhe bina nahi",(await m.f("/api/state",{reset:true})).s===400); ok("store reset nahi",(await st.f("/api/state",{reset:true,confirm:"RESET"})).s===403);
ok("store lock nahi badal sakta",(await st.f("/api/admin",{action:"factory-live",live:true,confirm:"REAL FACTORY"})).s===403);
ok("lock",(await m.f("/api/admin",{action:"factory-live",live:true,confirm:"REAL FACTORY"})).s===200);
ok("lock ke baad reset band",(await m.f("/api/state",{reset:true,confirm:"RESET"})).s===403); const lg=(await (await fetch(B+"/login")).text()); ok("live par DEMO patti nahi",!lg.includes("staging-banner"));
ok("unlock",(await m.f("/api/admin",{action:"factory-live",live:false,confirm:"DEMO MODE"})).s===200);
ok("reset chalta hai",(await m.f("/api/state",{reset:true,confirm:"RESET",niche:"forging"})).s===200);
const snap=(await m.f("/api/admin")).j.snapshots; ok("reset se pehle backup bana",snap[0].source==="pre-reset",snap[0].source);
// badi file: 4.5 MB se upar
const bk=(await m.f("/api/backup")).j; const cards=bk.db.forgingOps.filter(o=>o.kind==="JobCard"&&o.data.disp); let n=1000;
while(JSON.stringify(bk.db).length<9e6) for(const c of cards){n++;bk.db.forgingOps.push({...structuredClone(c),id:"big"+n,number:"JC-"+n})}
const body=gzipSync(JSON.stringify({confirm:"RESTORE",backup:bk})); let t=Date.now(); r=await m.f("/api/backup",new Uint8Array(body),{"content-type":"application/gzip"});
console.log("restore",r.s,r.j.error??"",(JSON.stringify(bk).length/1e6).toFixed(1)+"MB -> upload",(body.length/1e6).toFixed(2)+"MB",Date.now()-t+"ms", bk.db.forgingOps.length,"ops");
t=Date.now(); s=(await m.f("/api/state")).j; console.log("load",Date.now()-t+"ms"); t=Date.now(); r=await save(m,s,d=>{d.items[3].binLocation="BIG"}); console.log("save",r.s,r.j.error??"",Date.now()-t+"ms","request bytes",JSON.stringify(diffState(s.db,r.n)).length,"reply",r.len);
ok("9 MB data par save",r.s===200);
r=await m.f("/api/state",{reset:true,confirm:"RESET",niche:"forging"}); console.log("wapas demo",r.s);
// quotation server par
{ const C=await import("file:///"+process.cwd().replaceAll("\\","/").replaceAll(" ","%20")+"/lib/costing.ts"); const get=async j=>(await j.f("/api/state")).j; let a=await get(m); const n0=C.quotes(a.db).length; console.log("demo quotations",C.quotes(a.db).map(o=>o.number+" "+o.status).join());
const q0=C.quotes(a.db).find(o=>o.itemId&&o.status==="Open"), input=o=>({...C.quoteOf(o),customerId:o.customerId??"",itemId:o.itemId??"",qty:o.qty,rate:o.rate,validTill:"2027-12-31"});
let e; r=await save(m,a,d=>{e=C.saveQuote(d,input(q0))}); ok("quotation save",r.s===200&&!e.error,(r.j.error??"")+(e.error??"")); a=await get(m); ok("wapas wahi padha",C.quotes(a.db).length===n0+1&&C.quotes(a.db).some(o=>o.number===e.op.number&&o.rate===q0.rate&&C.quoteActual&&C.quoteOf(o).cost.steelRate===94));
let w; r=await save(m,a,d=>{let i=0;w=C.quoteWon(d,C.quotes(d).find(o=>o.number===e.op.number).id,{orderNo:"T1",delivery:"2027-12-31",advance:0,code:"",customerId:"",stateCode:""},()=>"qo"+run+i++,(d,p)=>{d.counters[p]++;return p+"-"+String(d.counters[p]).padStart(3,"0")})}); ok("haan par order bana",r.s===200&&!w,(r.j.error??"")+(w??"")); a=await get(m);
ok("order server par",a.db.salesOrders.some(o=>o.id===C.quotes(a.db).find(q=>q.number===e.op.number).data.orderId));
r=await save(m,a,d=>{C.quotes(d).find(o=>o.number===e.op.number).rate=1}); ok("band quotation nahi badalti",r.s>=400,r.s);
const before=JSON.stringify(C.quotes(a.db).map(o=>[o.number,o.rate,o.status]));
for(const u of ["st","bu"]){const x=jar();for(const[k,v]of pc.c)x.c.set(k,v);const l=await login(x,u+run);const b=await get(x);ok(u+" ko quotation nahi dikhti",l===200&&C.quotes(b.db).length===0&&!JSON.stringify(b.db).includes("Demo Farm Implements"),l);
r=await save(x,b,d=>{d.items[0].binLocation=u+run});ok(u+" ke save se quotation nahi mitti",r.s===200&&JSON.stringify(C.quotes((await get(m)).db).map(o=>[o.number,o.rate,o.status]))===before,r.s+(r.j.error??""));
const b2=await get(x); r=await save(x,b2,d=>{d.forgingOps.unshift({...q0,id:"hack"+u+run,number:"QT-900"})}); ok(u+" quotation nahi daal sakta",!C.quotes((await get(m)).db).some(o=>o.number==="QT-900"),r.s)}
r=await m.f("/api/state",{reset:true,confirm:"RESET",niche:"forging"}); console.log("wapas demo",r.s); }
