import readline from 'node:readline';
import http from 'node:http';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {keychainToken} from '../src/mcp-auth.mjs';

const fail=code=>Object.assign(Error(code),{code});
const maximumReplyBytes=12*1024*1024;

// This client uses the existing native user's MCP credential only on the
// already authenticated loopback ingress. No public listener, second runtime,
// cloud service, redirect, environment proxy, or credential export.
export function loopbackMcpEndpoint(value='http://127.0.0.1:8790/mcp'){
 let url;try{url=new URL(value);}catch{throw fail('MCP_LOOPBACK_URL_INVALID');}
 if(url.protocol!=='http:'||url.username||url.password||url.search||url.hash||
    url.pathname!=='/mcp'||!['127.0.0.1','[::1]','localhost'].includes(url.hostname))
  throw fail('MCP_LOOPBACK_URL_INVALID');
 // Resolve the local alias deterministically; never use DNS for a bearer.
 if(url.hostname==='localhost')url.hostname='127.0.0.1';
 return url;
}
export async function localMcpRequest(endpoint,token,raw){
 const url=loopbackMcpEndpoint(endpoint);
 return new Promise((resolve,reject)=>{
  const req=http.request(url,{method:'POST',agent:false,signal:AbortSignal.timeout(180000),
   headers:{authorization:'Bearer '+token,'content-type':'application/json',accept:'application/json, text/event-stream','content-length':Buffer.byteLength(raw)}},async res=>{
   if(res.statusCode<200||res.statusCode>=300){
    // Never follow a redirect or return untrusted server error text.
    res.destroy();reject(fail('MCP_LOOPBACK_HTTP_'+res.statusCode));return;
   }
   try{
    const chunks=[];let size=0;
    for await(const chunk of res){
     size+=chunk.length;if(size>maximumReplyBytes){res.destroy();throw fail('MCP_LOOPBACK_RESPONSE_TOO_LARGE');}
     chunks.push(chunk);
    }
    resolve({body:Buffer.concat(chunks).toString('utf8'),contentType:res.headers['content-type']??''});
   }catch(error){reject(error);}
  });
  req.on('error',reject);req.end(raw);
 });
}
const errorResponse=(id,code,message)=>({jsonrpc:'2.0',...(id!==undefined?{id}:{}),error:{code,message}});

export async function runLoopbackProxy({endpoint=process.env.PERSONAL_COMMANDS_MCP_URL??'http://127.0.0.1:8790/mcp',
 readToken=()=>keychainToken('komlan-computer-agent-mcp',os.userInfo().username),
 request=localMcpRequest,input=process.stdin,output=process.stdout}={}){
 const url=loopbackMcpEndpoint(endpoint); // validate before reading the credential
 const token=await readToken();
 const requestTransport=request;
 const emit=message=>output.write(JSON.stringify(message)+'\n');
 async function forward(raw){
  let request;try{request=JSON.parse(raw);}catch{emit(errorResponse(undefined,-32700,'Invalid JSON received by loopback MCP proxy.'));return;}
  try{
   const {body,contentType}=await requestTransport(url,token,raw);
   if(!body.trim())return;
   const payloads=contentType.includes('text/event-stream')||/^data:/m.test(body)?
    body.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trim()).filter(data=>data&&data!=='[DONE]'):[body.trim()];
   for(const payload of payloads){
    try{emit(JSON.parse(payload));}catch{emit(errorResponse(request?.id,-32603,'Loopback MCP returned invalid JSON.'));}
   }
  }catch(error){
   const status=String(error?.code??'').match(/^MCP_LOOPBACK_HTTP_(\d{3})$/);
   emit(errorResponse(request?.id,-32001,status?'Loopback MCP HTTP '+status[1]:'Loopback MCP transport failed; reconcile an uncertain effect before retrying.'));
  }
 }
 const rl=readline.createInterface({input,crlfDelay:Infinity}),pending=new Set();
 try{
  for await(const line of rl){
   if(!line.trim())continue;
   const p=forward(line).finally(()=>pending.delete(p));pending.add(p);
  }
 }finally{rl.close();await Promise.allSettled([...pending]);}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await runLoopbackProxy();}catch(error){console.error(JSON.stringify({error:{code:error?.code??'MCP_LOOPBACK_UNAVAILABLE'}}));process.exitCode=1;}
}
