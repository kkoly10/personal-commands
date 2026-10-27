import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import https from 'node:https';
import {spawn} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

test('actual Windows bootstrap rejects an untrusted chain then reconnects and commits one owned file without a process restart',{skip:process.platform!=='win32',timeout:30000},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-real-tls-bootstrap-owned-'));
 const state=path.join(root,'state'),fixtureProfile=path.join(root,'profile'),effect=path.join(root,'verified-effect.txt');
 await fs.mkdir(path.join(state,'runtime'),{recursive:true});await fs.mkdir(fixtureProfile);
 const read=name=>fs.readFile(new URL('./fixtures/device-tls/'+name,import.meta.url),'utf8');
 const [cert,key,badCert,badRoot,badKey]=await Promise.all(['test.crt','test.key','untrusted-server.crt','untrusted-root.crt','untrusted-server.key'].map(read));
 const nonce=randomUUID(),expected='actual authenticated runtime effect '+nonce;
 const job={id:randomUUID(),tool:'filesystem.write',args:{path:effect,content:expected,operationId:'owned-tls-write-'+nonce},principal:createHash('sha256').update('owned-principal-'+nonce).digest('hex'),deadline:Date.now()+25000};
 let tlsRejections=0,announcements=0,jobsSent=0,result,child,stderr='',stdout='';
 const server=https.createServer({cert:badCert+'\n'+badRoot,key:badKey},async(req,res)=>{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const body=chunks.length?JSON.parse(Buffer.concat(chunks)):{};
  res.writeHead(200,{'content-type':'application/json'});
  if(req.url.endsWith('/announce')){announcements++;res.end('{}');}
  else if(req.url.includes('/poll?')){if(jobsSent===0){jobsSent++;res.end(JSON.stringify({job}));}else{await delay(50);res.end('{"job":null}');}}
  else if(req.url.endsWith('/result')){result=body;res.end('{"accepted":true}');}
  else res.end('{}');
 });
 // A real TLS rejection, independent of worker reports, switches the owned
 // server to the approved certificate. No root is installed or verification disabled.
 server.on('tlsClientError',()=>{tlsRejections++;server.setSecureContext({cert,key});});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{
  if(child&&child.exitCode===null&&child.signalCode===null){const closed=new Promise(resolve=>child.once('close',resolve));child.kill();await closed;}
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  await fs.rm(root,{recursive:true,force:true,maxRetries:15,retryDelay:100});
  assert.equal(await fs.stat(root).then(()=>true,()=>false),false,'owned encrypted fixture and effect must be removed');
 });
 const {windowsHelper}=await import('../src/platform/windows.mjs');
 const connection={url:'https://127.0.0.1:'+server.address().port,servername:'personal-commands-hub',ca:cert,deviceId:randomUUID(),token:'synthetic-owned-device-token-'+nonce};
 await fs.writeFile(path.join(state,'cloud-connection.dpapi'),await windowsHelper('secret',JSON.stringify(connection),['-Action','protect']));
 // Development-only synthetic permission in owned state, never installed owner state.
 await fs.writeFile(path.join(state,'runtime/full-control.json'),JSON.stringify({version:1,mode:'full',noticeVersion:1,confirmedOnDevice:true,updatedAt:new Date().toISOString()}));
 const entry=process.env.PC_BOOTSTRAP_ENTRY??fileURLToPath(new URL('../scripts/start-device.mjs',import.meta.url));
 child=spawn(process.execPath,[entry],{windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,USERPROFILE:fixtureProfile,PC_DEVICE_STATE:state,AGENT_STATE_DIR:path.join(state,'runtime'),POLICY_PROFILE:'developer',LOCAL_MCP_TOKEN:'',LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE:'',KILL_SWITCH_FILE:path.join(state,'runtime/KILL_SWITCH'),AUDIT_LOG_FILE:path.join(state,'runtime/audit.jsonl'),IDEMPOTENCY_FILE:path.join(state,'runtime/idempotency.jsonl'),HUMAN_VERIFICATION_GUARD_FILE:path.join(state,'runtime/guard.json')}});
 const initialPid=child.pid;child.stdout.on('data',data=>stdout+=data);child.stderr.on('data',data=>stderr+=data);
 for(let n=0;n<180&&!result&&child.exitCode===null&&child.signalCode===null;n++)await delay(100);
 let startupCode;try{const row=JSON.parse(await fs.readFile(path.join(state,'startup-error.json'),'utf8'));startupCode=['SELF_SIGNED_CERT_IN_CHAIN','DEPTH_ZERO_SELF_SIGNED_CERT','DEVICE_AUTHORITY_BUSY'].includes(row.code)?row.code:'OTHER_RECORDED_FAILURE';}catch{}
 t.diagnostic(JSON.stringify({pid:initialPid,exitCode:child.exitCode,tlsRejections,announcements,jobsSent,resultReceived:Boolean(result),startupCode,stdoutBytes:stdout.length,stderrBytes:stderr.length}));
 assert.equal(child.exitCode,null,'bootstrap exited instead of recovering: '+startupCode);
 assert.equal(child.pid,initialPid);assert(tlsRejections>=1,'an actual invalid chain must be rejected');
 assert.equal(announcements,1);assert.equal(jobsSent,1);assert.equal(result?.id,job.id);assert.equal(result?.result?.error,undefined);
 const bytes=await fs.readFile(effect);assert.equal(bytes.toString(),expected);
 t.diagnostic(JSON.stringify({effectSha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,sameProcess:true,actualRuntime:true,tlsValidationPreserved:true,ownedRootCleanupRegistered:true}));
});
