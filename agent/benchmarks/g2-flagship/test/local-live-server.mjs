// Explicit disposable local integration fixture. Never deployed or used as the
// hosted connection adapter; the real adapter retains exact-target TLS checks.
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {Pool} from 'pg';
import {createHandler,schema} from '../api/tasks.mjs';
const socket='/tmp/pc-g2-pg-20261017-a1';
const pool=new Pool({host:socket,user:os.userInfo().username,database:'postgres',max:3,connectionTimeoutMillis:3000});
const identity=(await pool.query("select current_setting('listen_addresses') as listen,exists(select 1 from pg_namespace where nspname=$1) as occupied",[schema])).rows[0];
if(identity.listen!==''||identity.occupied)throw Error('UNIQUE_SOCKET_ONLY_QA_AREA_REQUIRED');
await pool.query(`create schema ${schema};create table ${schema}.tasks(id uuid primary key default gen_random_uuid(),title text not null check(length(title) between 1 and 200),done boolean not null default false,operation_key text unique not null,created_at timestamptz not null default now())`);
let dropNextPostReply=false,failNextPatch=false,failNextPostReply=false;
const observations=[];
const handler=createHandler({db:()=>pool});
const server=http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://127.0.0.1');
  if(url.pathname==='/__qa/control'&&req.method==='POST'){
   let input='';for await(const b of req){input+=b;if(input.length>1024)throw Error('CONTROL_TOO_LARGE');}
   const body=JSON.parse(input);dropNextPostReply=body.dropNextPostReply===true;failNextPatch=body.failNextPatch===true;failNextPostReply=body.failNextPostReply===true;
   res.setHeader('content-type','application/json');return res.end('{"configured":true}');
  }
  if(url.pathname==='/__qa/observations'){res.setHeader('content-type','application/json');return res.end(JSON.stringify(observations));}
  if(url.pathname==='/api/tasks'){
   res.setHeader('x-personal-commands-qa','local-postgres-unix-socket');
   if(req.method==='PATCH'&&failNextPatch){failNextPatch=false;res.writeHead(503,{'content-type':'application/json'});return res.end('{"error":"QA_DATABASE_UNAVAILABLE"}');}
   if(req.method==='POST'){
    let raw='';for await(const b of req){raw+=b;if(Buffer.byteLength(raw)>16384)break;}
    req.body=raw;
    let body;try{body=JSON.parse(raw);}catch{}
    const entry={method:'POST',operationKey:body?.operationKey??null,title:body?.title??null};observations.push(entry);
    if(failNextPostReply){
     failNextPostReply=false;
     return handler(req,{set statusCode(v){entry.status=v},setHeader(){},end(){entry.wireStatus=503;entry.replyFailedAfterCommit=true;res.writeHead(503,{'content-type':'application/json'});res.end('{"error":"QA_AMBIGUOUS_COMMIT"}');}});
    }
    if(dropNextPostReply){
     dropNextPostReply=false;
     return handler(req,{set statusCode(v){entry.status=v},setHeader(){},end(){entry.replyDropped=true;res.destroy();}});
    }
    const end=res.end.bind(res);res.end=(...args)=>{entry.status=res.statusCode;return end(...args)};
   }
   return handler(req,res);
  }
  if(url.pathname==='/session-note'){res.setHeader('content-type','text/html');return res.end('<!doctype html><title>G2 QA session note</title><h1>G2 QA session note</h1><p>Synthetic second tab for crash restoration.</p>');}
  if(url.pathname==='/'){
   const html=await fs.readFile(new URL('../public/index.html',import.meta.url));
   observations.push({method:'GET',page:'/',htmlSha256:createHash('sha256').update(html).digest('hex'),at:new Date().toISOString()});
   res.setHeader('content-type','text/html; charset=utf-8');res.setHeader('cache-control','no-store');return res.end(html);
  }
  res.writeHead(404);res.end('Not found');
 }catch{if(!res.headersSent)res.writeHead(400);res.end('Bad fixture request');}
});
server.listen(61930,'127.0.0.1',()=>console.log('LOCAL_PG_HTTP_FIXTURE_READY 61930'));
process.on('SIGTERM',async()=>{server.closeAllConnections();server.close();await pool.query(`drop schema ${schema} cascade`);await pool.end();console.log('LOCAL_PG_QA_SCHEMA_REMOVED');process.exit(0)});
