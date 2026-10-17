import {Pool} from 'pg';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
export const schema='pc_g2_qa_20261017';
export function verifiedConnection(value){
 const u=new URL(value);
 if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!=='aws-1-us-east-1.pooler.supabase.com'||
    u.port!=='6543'||u.pathname!=='/postgres'||u.username!=='pc_g2_qa_20261017.gotyqamdmjxadntkvhkk'||u.search||u.hash)throw Error('QA_CONNECTION_TARGET_MISMATCH');
 return value;
}
export function poolOptions(value){
 return {connectionString:verifiedConnection(value),ssl:{rejectUnauthorized:true,ca:readFileSync(new URL('../certs/prod-ca-2021.crt',import.meta.url),'utf8')},max:2,connectionTimeoutMillis:10000,idleTimeoutMillis:1000,query_timeout:10000};
}
let pool;
export function getPool(){
 if(!pool)pool=new Pool(poolOptions(process.env.PC_G2_DATABASE_URL));
 return pool;
}
export async function readBody(req){
 let body;
 try{body=req.body;}catch(error){
  if(error.statusCode===400)throw new SyntaxError('INVALID_JSON');
  if(error.statusCode===413)throw Error('BODY_TOO_LARGE');
  throw error;
 }
 if(body!==undefined){
  const encoded=Buffer.isBuffer(body)?body.toString('utf8'):typeof body==='string'?body:JSON.stringify(body);
  if(Buffer.byteLength(encoded)>8192)throw Error('BODY_TOO_LARGE');
  return typeof body==='string'||Buffer.isBuffer(body)?JSON.parse(encoded):body;
 }
 const parts=[];let bytes=0;
 for await(const chunk of req){const b=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);bytes+=b.length;if(bytes>8192)throw Error('BODY_TOO_LARGE');parts.push(b);}
 return JSON.parse(Buffer.concat(parts,bytes).toString('utf8')||'{}');
}
export function createHandler({db=getPool,canary=()=>process.env.PC_G2_SECRET}={}){
 return async(req,res)=>{
  const reply=(status,data)=>{res.statusCode=status;res.setHeader('content-type','application/json');res.setHeader('cache-control','no-store');res.end(JSON.stringify(data));};
  try{
   if(!['GET','POST','PATCH'].includes(req.method)){res.setHeader('allow','GET, POST, PATCH');return reply(405,{error:'METHOD_NOT_ALLOWED'});}
   if(req.method==='GET'){
    const rows=await db().query(`select id,title,done from ${schema}.tasks order by created_at,id`);
    return reply(200,{tasks:rows.rows,project:'gotyqamdmjxadntkvhkk',schema,canarySha256:canary()?createHash('sha256').update(canary()).digest('hex'):null});
   }
   const body=await readBody(req);
   if(!body||typeof body!=='object'||Array.isArray(body))return reply(422,{error:req.method==='POST'?'INVALID_TASK':'INVALID_UPDATE'});
   if(req.method==='POST'){
    if(typeof body.title!=='string'||!body.title.trim()||body.title.length>200||typeof body.operationKey!=='string'||!/^[A-Za-z0-9_-]{8,100}$/.test(body.operationKey))return reply(422,{error:'INVALID_TASK'});
    const created=await db().query(`insert into ${schema}.tasks(title,operation_key) values($1,$2) on conflict(operation_key) do nothing returning id,title,done`,[body.title.trim(),body.operationKey]);
    if(created.rows[0])return reply(201,created.rows[0]);
    const existing=await db().query(`select id,title,done from ${schema}.tasks where operation_key=$1`,[body.operationKey]);
    if(!existing.rows[0])return reply(503,{error:'RECONCILE_UNAVAILABLE'});
    if(existing.rows[0].title!==body.title.trim())return reply(409,{error:'IDEMPOTENCY_CONFLICT'});
    return reply(200,existing.rows[0]);
   }
   if(req.method==='PATCH'){
    if(typeof body.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(body.id)||typeof body.done!=='boolean')return reply(422,{error:'INVALID_UPDATE'});
    const r=await db().query(`update ${schema}.tasks set done=$1 where id=$2 returning id,title,done`,[body.done,body.id]);
    return r.rows[0]?reply(200,r.rows[0]):reply(404,{error:'NOT_FOUND'});
   }
   return reply(405,{error:'METHOD_NOT_ALLOWED'});
  }catch(error){
   // Never return SQL, a URL, a password, a server stack or driver messages.
   return reply(error.message==='BODY_TOO_LARGE'?413:error instanceof SyntaxError?400:503,{error:error.message==='BODY_TOO_LARGE'?'BODY_TOO_LARGE':error instanceof SyntaxError?'INVALID_JSON':'QA_DATABASE_UNAVAILABLE'});
  }
 };
}
export default createHandler();
