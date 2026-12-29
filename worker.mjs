const IDS=new Set(['r302','a203','p102','b110','d102','c307','c312','b5','a4','404','210','522','g302','c1']);
const FIELDS=new Set(['rented','rent','str','buyer','agent','favorite']);
const COOKIE='avon_tour_session';
const TTL=30*24*60*60;
const enc=new TextEncoder();
const noCache={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const json=(obj,status=200,headers={})=>new Response(JSON.stringify(obj),{status,headers:{...noCache,'Content-Type':'application/json; charset=utf-8',...headers}});
const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
async function equal(a,b){
  const [x,y]=await Promise.all([crypto.subtle.digest('SHA-256',enc.encode(a)),crypto.subtle.digest('SHA-256',enc.encode(b))]);
  let n=0;const l=new Uint8Array(x),r=new Uint8Array(y);for(let i=0;i<l.length;i++)n|=l[i]^r[i];return n===0;
}
async function sign(code,data){
 const key=await crypto.subtle.importKey('raw',enc.encode(code),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return hex(await crypto.subtle.sign('HMAC',key,enc.encode(data)));
}
function sessionCookie(value,age){return COOKIE+'='+value+'; Path=/; Max-Age='+age+'; HttpOnly; Secure; SameSite=Strict';}
async function authenticated(request,code){
 const token=(request.headers.get('Cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='))?.slice(COOKIE.length+1)||'';
 const [exp,nonce,sig,...other]=token.split('.');
 if(other.length||!/^\d{10}$/.test(exp||'')||!(/^[a-f0-9]{32}$/.test(nonce||''))||!(/^[a-f0-9]{64}$/.test(sig||''))) return false;
 const ts=Math.floor(Date.now()/1000); if(Number(exp)<=ts||Number(exp)>ts+TTL+60)return false;
 return equal(sig,await sign(code,exp+'.'+nonce));
}
async function body(request,max=3000000){
 if(!(request.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))throw Error('Invalid body');
 const size=Number(request.headers.get('Content-Length')||'0');if(size>max)throw Error('Body too large');
 const raw=await request.text();if(enc.encode(raw).length>max)throw Error('Body too large');return JSON.parse(raw);
}
function valid(item){
 if(!item||!(item.id==='tour-logistics'?item.field==='agent':IDS.has(item.id)&&FIELDS.has(item.field))||typeof item.value!=='string'||!Number.isSafeInteger(item.expected)||item.expected<0)return false;
 if(item.field==='favorite')return ['0','1'].includes(item.value);
 if(item.field==='rented'||item.field==='str')return ['','yes','no'].includes(item.value);
 if(item.field==='rent')return item.value===''||(item.value.length<=32&&Number.isFinite(Number(item.value))&&Number(item.value)>=0);
 return item.value.length<=50000&&enc.encode(item.value).length<=200000;
}
const SCHEMA=[
 "CREATE TABLE IF NOT EXISTS note_fields (property_id TEXT NOT NULL, field TEXT NOT NULL, value TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>=1), updated_at TEXT NOT NULL, PRIMARY KEY(property_id,field))",
 "CREATE TABLE IF NOT EXISTS note_history (property_id TEXT NOT NULL, field TEXT NOT NULL, revision INTEGER NOT NULL, value TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(property_id,field,revision))",
 "CREATE TRIGGER IF NOT EXISTS note_history_insert AFTER INSERT ON note_fields BEGIN INSERT INTO note_history (property_id,field,revision,value,updated_at) VALUES (NEW.property_id,NEW.field,NEW.revision,NEW.value,NEW.updated_at); END",
 "CREATE TRIGGER IF NOT EXISTS note_history_update AFTER UPDATE ON note_fields BEGIN INSERT INTO note_history (property_id,field,revision,value,updated_at) VALUES (NEW.property_id,NEW.field,NEW.revision,NEW.value,NEW.updated_at); END"
];
let initializedDb=null;
async function ensure(db){if(initializedDb===db)return;await db.batch(SCHEMA.map(s=>db.prepare(s)));initializedDb=db;}
async function rows(db){const r=await db.prepare("SELECT property_id AS id, field, value, revision, updated_at FROM note_fields ORDER BY property_id,field").all();return r.results||[];}
function changeStatement(db,c){
 if(c.expected===0)return db.prepare("INSERT INTO note_fields(property_id,field,value,revision,updated_at) VALUES (?1,?2,?3,1,datetime('now')) ON CONFLICT(property_id,field) DO NOTHING RETURNING property_id AS id,field,revision").bind(c.id,c.field,c.value);
 return db.prepare("UPDATE note_fields SET value=?3,revision=revision+1,updated_at=datetime('now') WHERE property_id=?1 AND field=?2 AND revision=?4 RETURNING property_id AS id,field,revision").bind(c.id,c.field,c.value,c.expected);
}
export default {
 async fetch(request,env){
   const url=new URL(request.url),path=url.pathname,method=request.method;
   if(!path.startsWith('/api/tour/'))return env.ASSETS.fetch(request);
   const db=env.AVON_DB,code=env.TOUR_CODE;
   if(!db||typeof code!=='string'||code.length<24)return json({configured:false,error:'Private notes are not configured.'},503);
   if(!['GET','HEAD'].includes(method)&&request.headers.get('Origin')!==url.origin)return json({error:'Same-origin request required.'},403);
   try{
     if(path==='/api/tour/session'){
       if(method==='GET')return json({configured:true,authenticated:await authenticated(request,code)});
       if(method==='DELETE')return json({ok:true},200,{'Set-Cookie':sessionCookie('',0)});
       if(method==='POST'){
         let data;try{data=await body(request,4096);}catch{return json({error:'Invalid sign-in request.'},400);}
         if(typeof data?.code!=='string'||data.code.length>512||!(await equal(data.code,code)))return json({error:'Incorrect private access code.'},401);
         await ensure(db);
         const exp=String(Math.floor(Date.now()/1000)+TTL),nonce=hex(crypto.getRandomValues(new Uint8Array(16))),unsigned=exp+'.'+nonce;
         return json({ok:true},200,{'Set-Cookie':sessionCookie(unsigned+'.'+await sign(code,unsigned),TTL)});
       }
       return json({error:'Method not allowed.'},405);
     }
     if(path!=='/api/tour/state')return json({error:'Not found.'},404);
     if(!await authenticated(request,code))return json({error:'Sign in required.'},401);
     await ensure(db);
     if(method==='GET')return json({rows:await rows(db)});
     if(method!=='PATCH')return json({error:'Method not allowed.'},405);
     let data;try{data=await body(request);}catch{return json({error:'Invalid changes.'},400);}
     const changes=data?.changes;
     if(!Array.isArray(changes)||!changes.length||changes.length>IDS.size*FIELDS.size+1||!changes.every(valid)||new Set(changes.map(c=>c.id+'|'+c.field)).size!==changes.length)return json({error:'Invalid note fields.'},400);
     // Each field uses optimistic version checking; trigger history retains every accepted version.
     const results=await db.batch(changes.map(c=>changeStatement(db,c)));
     const applied=[],conflicts=[];
     changes.forEach((c,i)=>{const result=results[i]?.results?.[0];if(result)applied.push(result);else conflicts.push({id:c.id,field:c.field});});
     return json({applied,conflicts,rows:await rows(db)});
   }catch{return json({error:'Notes service unavailable; keep your local backup and retry.'},503);}
 }
};
export {SCHEMA};
