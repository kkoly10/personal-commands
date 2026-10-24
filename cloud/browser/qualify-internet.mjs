// Operator acceptance only. Private config contains the existing hub credential.
// Never put that file, native profiles, or viewer tokens in published evidence.
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {WebSocket} from '../connection/node_modules/ws/wrapper.mjs';
import {WebHubStore} from '../connection/src/web-hub-store.mjs';
import {createBrowserService} from '../connection/src/browser-service.mjs';
const root=path.resolve(process.argv[2]??'output/browser-cloud'),config=JSON.parse(await fs.readFile(path.join(root,'control-plane.private.json'),'utf8')),host=process.argv[3];
assert(/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host??''));
const readback=()=>JSON.parse(execFileSync('ssh',['-i','ssh/id_ed25519','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile=ssh/known_hosts','root@'+host,'curl -fsS http://127.0.0.1:9681/readback'],{cwd:root,encoding:'utf8',timeout:10000}));
const before=readback();assert.equal(before.writes,0,'Reconcile the previous fixture effects before another qualification.');
const store=new WebHubStore({url:config.url,ownerToken:config.owner}),service=createBrowserService(store,{ownerToken:config.owner,cloudDeviceId:config.deviceId,relayUrl:config.relayUrl,relaySecret:config.relaySecret});
const workspace=await service.workspace({execution:'cloud',profileId:'cloud-wss-20261023',operationId:'cloud-wss-open-20261023',url:'http://127.0.0.1:9681',width:1000,height:700}),meta=workspace._meta['pc/browser'];
await fs.writeFile(path.join(root,'viewer.private.json'),JSON.stringify(meta),{flag:'wx',mode:0o600});
const ws=new WebSocket(meta.url),started=Date.now(),pending=new Map(),frames=[];let id=0,latest,firstFrame;
const request=(action,args={})=>new Promise((resolve,reject)=>{const key=++id,timer=setTimeout(()=>{pending.delete(key);reject(Error('Viewer response unconfirmed'));},12000);pending.set(key,{resolve,reject,timer});ws.send(JSON.stringify({type:'request',id:key,action,args}));});
ws.on('error',()=>{});ws.on('message',bytes=>{const m=JSON.parse(bytes);if(m.type==='frame'){latest=m;firstFrame??=Date.now();frames.push({at:Date.now(),bytes:bytes.length});}if(m.type==='response'){const p=pending.get(m.id);if(p){clearTimeout(p.timer);pending.delete(m.id);m.error?p.reject(Object.assign(Error(m.error.code),m.error)):p.resolve(m.value);}}});
try{
 await new Promise((resolve,reject)=>{ws.once('open',resolve);ws.once('error',reject);});ws.send(JSON.stringify({type:'authenticate',ticket:meta.viewerToken}));
 for(let i=0;i<100&&!latest;i++)await delay(100);assert(latest,'Actual Internet WSS frame required');
 const initial=await request('status'),taken=await request('control',{controller:'human',leaseEpoch:initial.leaseEpoch});let sequence=0;
 const input=event=>request('input',{protocolVersion:2,pageId:latest.frame.pageId,documentGeneration:latest.frame.documentGeneration,viewportGeneration:latest.frame.viewportGeneration,leaseEpoch:taken.leaseEpoch,sequence:++sequence,deadline:Date.now()+4000,event});
 await input({kind:'text',text:'Internet WSS café 日本語'});await input({kind:'key',key:'Enter'});
 let actual;for(let i=0;i<15;i++){actual=readback();if(actual.writes===1)break;await delay(200);}assert.equal(actual.writes,1);assert.equal(actual.saved,'Internet WSS café 日本語');assert.equal(actual.fixtureId,before.fixtureId);
 const handed=await request('control',{controller:'agent',leaseEpoch:taken.leaseEpoch});assert.equal(handed.controller,'agent');
 const args={execution:'cloud',sessionId:meta.sessionId},observed=await service.call('browser.session.observe',args),field=observed.nodes.find(n=>n.role==='textbox');assert(field);
 const action={...args,operationId:'cloud-wss-agent-continuation-20261023',observationId:observed.observationId,action:{kind:'type',ref:field.ref,text:'Agent continuation café'}};
 await service.call('browser.session.act',action);assert.equal((await service.call('browser.session.act',action)).replayed,true);
 const fresh=await service.call('browser.session.observe',args);assert.equal(fresh.nodes.find(n=>n.role==='textbox').value,'Agent continuation café');assert.equal(readback().writes,1);
 await delay(800);await fs.writeFile(path.join(root,'linux-cloud-viewport.jpg'),Buffer.from(latest.jpeg,'base64'));
 const result={at:new Date().toISOString(),sourceCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),deviceId:config.deviceId,sessionId:meta.sessionId,kind:'actual-Windows-to-DigitalOcean-TLS-WebSocket-and-device-hub',firstFrameMs:firstFrame-started,frameSamples:frames.length,receivedFrameBytes:frames.reduce((sum,f)=>sum+f.bytes,0),viewport:{width:latest.frame.width,height:latest.frame.height,coordinateSpace:latest.frame.coordinateSpace},unicode:true,independentFixtureWrites:actual.writes,fixtureId:actual.fixtureId,controllerReturned:true,agentContinuation:true,logicalReplaySuppressed:true,realChatHost:false,physicalMobile:false,recording:false};
 await fs.writeFile(path.join(root,'internet-acceptance.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}finally{ws.close();for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Qualification ended'));}}
