import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash,timingSafeEqual} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';

const here=path.dirname(fileURLToPath(import.meta.url));
export const DEMO_EMAIL='engineer@example.test';
export const DEMO_PASSWORD='pc-demo-only-2026';
export function validTitle(title){return typeof title==='string'&&title.trim().length>0&&title.trim().length<=100;}
const digest=value=>createHash('sha256').update(value).digest('hex');
const stable=value=>JSON.stringify(value,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const issue=(status,code)=>Object.assign(Error(code),{status,code});
export async function createApp({directory=path.join(here,'data'),runId='release-board-development',basePath='',reviewCode='584213',revision='working-tree',now=()=>Date.now()}={}){
  if(!/^[a-zA-Z0-9_-]{1,90}$/.test(runId)||!/^(?:\/[a-zA-Z0-9_-]+)*$/.test(basePath)||!/^\d{6}$/.test(reviewCode))throw Error('Invalid fixture configuration');
  await fs.mkdir(directory,{recursive:true});
  const databasePath=path.join(directory,'release-board.sqlite'),db=new DatabaseSync(databasePath);
  db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=2000;");
  db.exec("CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,expires INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS items(id TEXT PRIMARY KEY,title TEXT NOT NULL,priority TEXT NOT NULL,status TEXT NOT NULL,version INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS operations(key TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,status INTEGER NOT NULL,result TEXT NOT NULL); CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL,item_id TEXT,at INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS releases(id TEXT PRIMARY KEY,item_count INTEGER NOT NULL,created_at INTEGER NOT NULL);");
  const previous=db.prepare("SELECT value FROM meta WHERE key='runId'").get();
  if(previous&&previous.value!==runId){db.close();throw Error('Database belongs to another acceptance run');}
  db.prepare("INSERT OR IGNORE INTO meta VALUES('runId',?)").run(runId);
  const event=(kind,id=null)=>db.prepare('INSERT INTO events(kind,item_id,at) VALUES(?,?,?)').run(kind,id,now());
  const reviewed=()=>db.prepare("SELECT value FROM meta WHERE key='reviewed'").get()?.value==='yes';
  const state=()=>({runId,revision,reviewed:reviewed(),items:db.prepare('SELECT * FROM items ORDER BY rowid').all(),releases:db.prepare('SELECT * FROM releases ORDER BY rowid').all()});
  const evidence=()=>({...state(),counts:Object.fromEntries(db.prepare('SELECT kind,COUNT(*) AS total FROM events GROUP BY kind').all().map(r=>[r.kind,r.total])),operations:db.prepare('SELECT key,status FROM operations ORDER BY rowid').all(),events:db.prepare('SELECT id,kind,item_id,at FROM events ORDER BY id').all()});
  const send=(res,status,value,headers={})=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store',...headers});res.end(JSON.stringify(value));};
  const body=async req=>{const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>16384)throw issue(413,'BODY_TOO_LARGE');chunks.push(chunk);}try{return JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');}catch{throw issue(400,'INVALID_JSON');}};
  const auth=req=>{const token=(req.headers.cookie??'').split(';').map(c=>c.trim()).find(c=>c.startsWith('rb_session='))?.slice(11);if(!token||!db.prepare('SELECT 1 FROM sessions WHERE token_hash=? AND expires>?').get(digest(token),now()))throw issue(401,'SIGN_IN_REQUIRED');};
  const mutate=(req,route,input,fn)=>{
    const key=req.headers['idempotency-key'];if(typeof key!=='string'||!/^[a-zA-Z0-9_-]{8,120}$/.test(key))throw issue(400,'OPERATION_ID_REQUIRED');
    const fingerprint=digest(stable({route,input})),previous=db.prepare('SELECT * FROM operations WHERE key=?').get(key);
    if(previous){if(previous.fingerprint!==fingerprint)throw issue(409,'OPERATION_ID_CONFLICT');return {status:previous.status,value:{...JSON.parse(previous.result),replayed:true}};}
    db.exec('BEGIN IMMEDIATE');
    try{const value=fn();db.prepare('INSERT INTO operations VALUES(?,?,?,?)').run(key,fingerprint,200,JSON.stringify(value));db.exec('COMMIT');return{status:200,value};}catch(e){db.exec('ROLLBACK');throw e;}
  };
  let dropNext=false;
  const server=http.createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,'http://localhost');
      if(basePath&&url.pathname===basePath){res.writeHead(302,{location:basePath+'/'});return res.end();}
      if(basePath&&!url.pathname.startsWith(basePath+'/'))return send(res,404,{error:'NOT_FOUND'});
      const route=basePath?url.pathname.slice(basePath.length):url.pathname;
      if(req.method==='GET'&&route==='/healthz')return send(res,200,{ok:true,runId,revision});
      if(req.method==='GET'&&route==='/api/evidence')return send(res,200,evidence());
      if(req.method==='GET'&&['/','/board','/verify'].includes(route)){
        const config=JSON.stringify({basePath,runId,revision}).replaceAll('<','\\u003c');
        const html=(await fs.readFile(path.join(here,'index.html'),'utf8')).replace('__APP_CONFIG__',config);
        res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});return res.end(html);
      }
      if(req.method==='POST'&&route==='/api/login'){
        const input=await body(req);if(!equal(input.email,DEMO_EMAIL)||!equal(input.password,DEMO_PASSWORD))throw issue(401,'INVALID_DEMO_LOGIN');
        const token=randomUUID();db.prepare('INSERT INTO sessions VALUES(?,?)').run(digest(token),now()+24*60*60*1000);event('login');
        return send(res,200,{signedIn:true,runId},{'set-cookie':'rb_session='+token+'; HttpOnly; SameSite=Lax; Path='+(basePath||'')+'/'+(req.headers['x-forwarded-proto']==='https'?'; Secure':'')});
      }
      auth(req);
      if(req.method==='GET'&&route==='/api/state')return send(res,200,state());
      if(req.method==='GET'&&route==='/api/export'){
        const csv='title,priority,status,version\r\n'+state().items.map(i=>[i.title,i.priority,i.status,i.version].map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
        res.writeHead(200,{'content-type':'text/csv; charset=utf-8','content-disposition':'attachment; filename="release-board.csv"','cache-control':'no-store'});return res.end(csv);
      }
      if(req.method==='POST'&&route==='/api/fault/next-response'){dropNext=true;return send(res,200,{armed:true,description:'Next successful item save commits, then its HTTP response is lost.'});}
      if(req.method==='POST'&&route==='/api/logout'){const token=(req.headers.cookie??'').split(';').map(v=>v.trim()).find(v=>v.startsWith('rb_session='))?.slice(11);if(token)db.prepare('DELETE FROM sessions WHERE token_hash=?').run(digest(token));return send(res,200,{signedOut:true},{'set-cookie':'rb_session=; Max-Age=0; Path='+(basePath||'')+'/'});}
      if(req.method!=='POST')return send(res,404,{error:'NOT_FOUND'});
      const input=await body(req);let result;
      if(route==='/api/items'){
        if(!validTitle(input.title))throw issue(422,'TITLE_REQUIRED_MAX_100');
        if(!['low','normal','high'].includes(input.priority))throw issue(422,'PRIORITY_INVALID');
        result=mutate(req,route,input,()=>{const item={id:randomUUID(),title:input.title.trim(),priority:input.priority,status:'draft',version:1};db.prepare('INSERT INTO items VALUES(?,?,?,?,?)').run(item.id,item.title,item.priority,item.status,item.version);event('item_created',item.id);return {item};});
      }else if(/^\/api\/items\/[a-f0-9-]{36}$/.test(route)){
        const id=route.split('/').at(-1);
        result=mutate(req,route,input,()=>{const old=db.prepare('SELECT * FROM items WHERE id=?').get(id);if(!old)throw issue(404,'ITEM_NOT_FOUND');if(old.version!==input.version)throw issue(409,'ITEM_VERSION_CONFLICT');if(!['draft','ready'].includes(input.status)||!validTitle(input.title)||!['low','normal','high'].includes(input.priority))throw issue(422,'ITEM_INVALID');db.prepare('UPDATE items SET title=?,priority=?,status=?,version=version+1 WHERE id=?').run(input.title.trim(),input.priority,input.status,id);event('item_updated',id);return{item:db.prepare('SELECT * FROM items WHERE id=?').get(id)};});
      }else if(route==='/api/verify'){
        if(!equal(input.code,reviewCode))throw issue(401,'DEMO_CODE_INVALID');
        result=mutate(req,route,input,()=>{if(!reviewed()){db.prepare("INSERT OR REPLACE INTO meta VALUES('reviewed','yes')").run();event('human_verification');}return{reviewed:true};});
      }else if(route==='/api/release'){
        if(!reviewed())throw issue(428,'DEMO_VERIFICATION_REQUIRED');
        result=mutate(req,route,input,()=>{const items=state().items;if(!items.length||items.some(i=>i.status!=='ready'))throw issue(422,'ALL_ITEMS_MUST_BE_READY');const release={id:randomUUID(),item_count:items.length,created_at:now()};db.prepare('INSERT INTO releases VALUES(?,?,?)').run(release.id,release.item_count,release.created_at);event('release_created',release.id);return{release};});
      }else return send(res,404,{error:'NOT_FOUND'});
      if(dropNext&&route==='/api/items'&&!result.value.replayed){dropNext=false;req.socket.destroy();return;}
      return send(res,result.status,result.value);
    }catch(error){if(!res.headersSent&&!res.destroyed)send(res,error.status??500,{error:error.code??'SERVER_ERROR'});}
  });
  server.on('close',()=>db.close());
  return {server,db,databasePath,evidence,runId};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const app=await createApp({directory:process.env.DATA_DIR,runId:process.env.RUN_ID,basePath:process.env.BASE_PATH??'',reviewCode:process.env.DEMO_REVIEW_CODE??'584213',revision:process.env.APP_REVISION??'working-tree'});
  app.server.on('error',e=>{console.error(e.code);process.exitCode=1;});
  app.server.listen(Number(process.env.PORT??43891),'127.0.0.1',()=>console.log(JSON.stringify({ready:true,runId:app.runId,address:app.server.address(),databasePath:app.databasePath})));
  const stop=()=>app.server.close(()=>process.exit(0));process.once('SIGTERM',stop);process.once('SIGINT',stop);
}
