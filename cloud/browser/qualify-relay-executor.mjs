// Actual installed executor qualification. It needs the owned loopback fixture
// on that exact device. Never uses a personal browser profile or external form.
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import {createHash,randomUUID} from 'node:crypto';import {setTimeout as delay} from 'node:timers/promises';
import {WebSocket} from '../connection/node_modules/ws/wrapper.mjs';import {WebHubStore} from '../connection/src/web-hub-store.mjs';
const [directory='output/browser-cloud',origin,execution,deviceId,cwd,resumeInput,runTag='20261024']=process.argv.slice(2),root=path.resolve(directory),config=JSON.parse(await fs.readFile(path.join(root,'control-plane.private.json'),'utf8')),resumeFlag=resumeInput==='fresh'?undefined:resumeInput;
assert(resumeFlag===undefined||resumeFlag==='resume-after-verified-save');assert(/^[a-zA-Z0-9_-]{1,40}$/.test(runTag));const suffix=runTag==='20261024'?'':'-'+runTag;
assert.equal(new URL(origin).protocol,'https:');assert(['local','cloud'].includes(execution));assert(/^[a-f0-9-]{36}$/.test(deviceId));assert(cwd);
const principal=createHash('sha256').update(config.owner).digest('hex'),store=new WebHubStore({url:config.url,ownerToken:config.owner});
const rpc=async(name,args)=>{
 const response=await fetch(origin+'/mcp/browser',{method:'POST',headers:{authorization:'Bearer '+config.owner,'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}}),signal:AbortSignal.timeout(30000)});assert.equal(response.status,200);
 const text=await response.text(),reply=JSON.parse(text.includes('data:')?text.split('\n').findLast(s=>s.startsWith('data:')).slice(5):text);assert(!reply.error);return reply.result;
};
const call=async(name,args)=>{const value=await rpc(name,args);assert(!value.isError,JSON.stringify(value.content));return value;};
const target={execution,deviceId};
const listed=(await call('browser.executors',{})).structuredContent.executors,executor=listed.find(e=>e.deviceId===deviceId);assert.equal(executor?.execution,execution);assert.equal(executor.mediaAvailable,true);
const readback=async()=>{
 if(execution==='cloud'){
  const {execFileSync}=await import('node:child_process');return JSON.parse(execFileSync('ssh',['-i','ssh/id_ed25519','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile=ssh/known_hosts','root@142.93.12.231','curl -fsS http://127.0.0.1:9681/readback'],{cwd:root,encoding:'utf8',timeout:10000}));
 }
 const p=await store.call({deviceId,tool:'process.exec',args:{executable:'node',args:['-e',"fetch('http://127.0.0.1:9681/readback').then(r=>r.text()).then(console.log)"],cwd,timeoutMs:10000},principal,requestId:randomUUID()});assert.equal(p.exitCode,0,JSON.stringify(p.error));const text=p.lines.filter(l=>l.kind==='stdout').map(l=>l.text).join('\n');return JSON.parse(text);
};
let ws,latest;const samples=[];let requests=new Map(),nextId=0;
const connect=async result=>{
 const meta=result._meta['pc/browser'];assert.equal(meta.deviceId,deviceId);assert(!JSON.stringify(result.content).includes(meta.viewerToken));latest=null;const start=Date.now();ws=new WebSocket(meta.url,{origin:'https://web-sandbox.oaiusercontent.com'});ws.on('error',()=>{});
 ws.on('message',bytes=>{const m=JSON.parse(bytes);if(m.type==='frame'){latest=m;samples.push({at:Date.now(),bytes:bytes.length});}else if(m.type==='response'){const p=requests.get(m.id);if(p){clearTimeout(p.timer);requests.delete(m.id);m.error?p.reject(Object.assign(Error(m.error.code),m.error)):p.resolve(m.value);}}});
 await new Promise((resolve,reject)=>{ws.once('open',resolve);ws.once('error',reject);});ws.send(JSON.stringify({type:'authenticate',ticket:meta.viewerToken}));for(let n=0;n<120&&!latest;n++)await delay(100);assert(latest,'Live exact-device frame required');return Date.now()-start;
};
const request=(action,args={})=>new Promise((resolve,reject)=>{const id=++nextId,timer=setTimeout(()=>{requests.delete(id);reject(Error('Viewer outcome unconfirmed'));},12000);requests.set(id,{resolve,reject,timer});ws.send(JSON.stringify({type:'request',id,action,args}));});
const disconnect=async()=>{if(!ws)return;const socket=ws;ws=null;await new Promise(resolve=>{socket.once('close',resolve);socket.close();});for(const p of requests.values()){clearTimeout(p.timer);p.reject(Error('Qualification disconnected'));}requests.clear();};
const label=executor.platform,operation='relay-'+label+'-'+runTag,checkpointFile=path.join(root,'relay-'+label+suffix+'.checkpoint.private.json');
let checkpoint;if(resumeFlag){checkpoint=JSON.parse(await fs.readFile(checkpointFile,'utf8'));assert.equal(checkpoint.phase,'saved_with_independent_readback');assert.equal(checkpoint.deviceId,deviceId);const actual=await readback();assert.equal(actual.fixtureId,checkpoint.before.fixtureId);assert.equal(actual.writes,checkpoint.before.writes+1);assert.equal(actual.saved,'Installed '+label+' · café 日本語');}
const before=checkpoint?.before??await readback();
if(!checkpoint){checkpoint={phase:'opening',deviceId,before};await fs.writeFile(checkpointFile,JSON.stringify(checkpoint),{flag:'wx',mode:0o600});}
const opened=resumeFlag?await call('browser.viewer.renew',{...target,sessionId:checkpoint.sessionId}):await call('browser.workspace',{...target,profileId:operation,operationId:operation+'-open',url:'http://127.0.0.1:9681',width:1050,height:720}),sessionId=opened.structuredContent.sessionId,bound={...target,sessionId};
checkpoint.sessionId=sessionId;await fs.writeFile(checkpointFile,JSON.stringify(checkpoint));
let settled=false;
try{
 const firstFrameMs=await connect(opened),status=await request('status'),human=resumeFlag?status:await request('control',{controller:'human',leaseEpoch:status.leaseEpoch});assert.equal(human.controller,'human');let sequence=0;
 const input=event=>request('input',{protocolVersion:2,pageId:latest.frame.pageId,documentGeneration:latest.frame.documentGeneration,viewportGeneration:latest.frame.viewportGeneration,leaseEpoch:human.leaseEpoch,sequence:++sequence,deadline:Date.now()+4000,event});
 const note='Installed '+label+' · café 日本語';if(!resumeFlag){checkpoint.phase='human_input_pending';await fs.writeFile(checkpointFile,JSON.stringify(checkpoint));await input({kind:'text',text:note});await input({kind:'key',key:'Enter'});}
 let actual;for(let n=0;n<20;n++){actual=await readback();if(actual.writes===before.writes+1)break;await delay(200);}assert.equal(actual.writes,before.writes+1);assert.equal(actual.fixtureId,before.fixtureId);assert.equal(actual.saved,note);
 checkpoint.phase='saved_with_independent_readback';await fs.writeFile(checkpointFile,JSON.stringify(checkpoint));await disconnect();await delay(300);
 const during=(await call('browser.session.observe',bound)).structuredContent,duringField=during.nodes.find(n=>n.role==='textbox');assert(duringField);
 const blocked=await rpc('browser.session.act',{...bound,operationId:operation+'-blocked-'+randomUUID(),observationId:during.observationId,action:{kind:'type',ref:duringField.ref,text:'SHOULD NEVER TYPE'}});assert.equal(blocked.isError,true,'Agent input must remain blocked after human disconnect');assert(JSON.stringify(blocked.content).includes('BROWSER_CONTROL_DENIED'),JSON.stringify(blocked.content));
 const unchanged=(await call('browser.session.observe',bound)).structuredContent;assert.equal(unchanged.nodes.find(n=>n.role==='textbox').value??'','');assert.equal((await readback()).writes,before.writes+1);
 await connect(await call('browser.viewer.renew',bound));const retained=await request('status');assert.equal(retained.controller,'human');const handed=await request('control',{controller:'agent',leaseEpoch:retained.leaseEpoch});assert.equal(handed.controller,'agent');
 const observed=(await call('browser.session.observe',bound)).structuredContent,field=observed.nodes.find(n=>n.role==='textbox');assert(field);
 const act={...bound,operationId:operation+'-agent-type',observationId:observed.observationId,action:{kind:'type',ref:field.ref,text:'Agent resumed · café'}};
 await call('browser.session.act',act);assert.equal((await call('browser.session.act',act)).structuredContent.replayed,true);assert.equal((await readback()).writes,before.writes+1);
 await delay(500);await fs.writeFile(path.join(root,'relay-'+label+suffix+'.jpg'),Buffer.from(latest.jpeg,'base64'));
 await disconnect();await call('browser.session.close',bound);settled=true;
 checkpoint.phase='complete';await fs.writeFile(checkpointFile,JSON.stringify(checkpoint));
 const result={at:new Date().toISOString(),origin,execution,deviceId,platform:label,sessionId,firstFrameMs,frameSamples:samples.length,receivedFrameBytes:samples.reduce((sum,s)=>sum+s.bytes,0),unicode:true,independentServerWrite:true,beforeWrites:before.writes,afterWrites:before.writes+1,humanDisconnectRetainsControl:true,agentInputBlockedUntilHandback:true,explicitHandback:true,semanticAgentContinuation:true,logicalReplaySuppressed:true,fixtureSessionClosed:true,resumedAfterExplicitReadback:!!resumeFlag,realChatHost:false,physicalPhone:false};await fs.writeFile(path.join(root,'relay-'+label+suffix+'-acceptance.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}finally{await disconnect();if(!settled)console.error(JSON.stringify({qualificationIncomplete:true,deviceId,sessionId,reconcileBeforeRetry:true}));}
