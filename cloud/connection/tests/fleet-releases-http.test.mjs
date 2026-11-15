import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createHash,generateKeyPairSync,randomUUID} from 'node:crypto';
import {ConnectionStore} from '../src/store.mjs';
import {signReleaseOffer} from '../../../agent/src/updates/release-offer.mjs';
const hash=value=>createHash('sha256').update(value).digest('hex');

async function fixture(t,{releaseId='http-release',members=[],signer=true}={}){
 const {publicKey,privateKey}=generateKeyPairSync('ed25519'),owner='synthetic-fleet-owner-token',token='synthetic-fleet-device-token',deviceId=randomUUID(),accountId=hash(owner),calls=[];
 const env={PC_DB_TRANSPORT:'synthetic-transport',PC_OWNER_TOKEN:owner,PC_SUPABASE_URL:'https://db.invalid',PC_SUPABASE_KEY:'synthetic-key',PC_RELEASE_PUBLIC_KEYS:JSON.stringify({fixture:publicKey.export({type:'spki',format:'pem'})}),PC_RELEASE_ARTIFACT_ORIGINS:JSON.stringify(['https://release.invalid']),PC_RELEASE_SIGNING_KEY:signer?privateKey.export({type:'pkcs8',format:'pem'}):'',PC_RELEASE_SIGNING_KEY_ID:'fixture'};
 const prior=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);
 t.after(()=>{for(const [key,value]of Object.entries(prior))if(value===undefined)delete process.env[key];else process.env[key]=value;});
 const manifest={schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId,sourceCommit:'b'.repeat(40),sequence:1,channel:'stable',accountId,deviceIds:[deviceId],issuedAt:Date.now()-1000,expiresAt:Date.now()+172800000,protocolVersion:1,stateVersion:1,artifacts:[{platform:'win32',arch:'x64',format:'tar.gz',url:'https://release.invalid/windows.tar.gz',bytes:100,sha256:'c'.repeat(64),treeDigest:'d'.repeat(64),entrypoint:'src/devices/runtime-child.mjs'}]};
 const envelope=signReleaseOffer(manifest,{keyId:'fixture',privateKey}),template={manifest,envelope,digest:hash(Buffer.from(envelope.payload,'base64'))};
 let offer=null;
 t.mock.method(ConnectionStore.prototype,'releaseRpc',async(action,body)=>{
  calls.push({action,body});assert.equal(body.accountId,accountId);
  if(['current','offer','report'].includes(action)){
   if(body.deviceId!==deviceId||body.tokenHash!==hash(token))throw Object.assign(Error('synthetic forbidden'),{code:'DEVICE_AUTHENTICATION_REQUIRED'});
   if(body.session!=='active-session')throw Object.assign(Error('synthetic old session'),{code:'DEVICE_SESSION_SUPERSEDED'});
  }
  if(action==='current')return {platform:'win32',template,offer};
  if(action==='offer')return offer={envelope:body.envelope,digest:body.digest};
  if(action==='status')return {template,devices:typeof members==='function'?members(deviceId):members};
  return {accepted:true,published:true};
 });
 const {default:handler}=await import('../api/index.mjs?fleet='+randomUUID());
 const server=http.createServer((req,res)=>handler(req,res));await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 const request=async(path,{auth=owner,body,method=body===undefined?'GET':'POST'}={})=>{
  const response=await fetch('http://127.0.0.1:'+server.address().port+path,{method,headers:{...(auth?{authorization:'Bearer '+auth}:{}),...(body!==undefined?{'content-type':'application/json'}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {status:response.status,body:await response.json(),cache:response.headers.get('cache-control')};
 };
 return {request,envelope,token,deviceId,calls,feed:'/devices/'+deviceId+'/release?session=active-session&channel=stable&arch=x64&protocolVersion=1&stateVersion=1'};
}

test('HTTP publication requires existing owner authentication before any release persistence',async t=>{
 const f=await fixture(t),body={channel:'stable',envelope:f.envelope};
 assert.equal((await f.request('/admin/releases/publish',{auth:null,body})).status,401);
 assert.equal((await f.request('/admin/releases/publish',{auth:'wrong-owner',body})).status,401);assert.equal(f.calls.length,0);
 const result=await f.request('/admin/releases/publish',{body});assert.equal(result.status,200);assert.equal(result.body.published,true);assert.equal(result.cache,'no-store');
 assert.deepEqual(f.calls.map(x=>x.action),['publish']);
});
test('HTTP cloud signing route authenticates before loading the fixed hosted verifier',async t=>{
 const f=await fixture(t),body={};
 const denied=await f.request('/admin/releases/prepare-sign',{auth:null,body});
 assert.equal(denied.status,401);assert.equal(denied.body.error.code,'CONNECTION_OWNER_REQUIRED');
 assert.equal(f.calls.length,0);
 const malformed=await f.request('/admin/releases/prepare-sign',{body});
 assert.equal(malformed.status,400);assert.equal(malformed.body.error.code,'RELEASE_SIGN_PREPARE_INVALID');
 assert.equal(f.calls.length,0);
});
test('HTTP feed binds URL device, bearer token, current session and unique bounded query fields',async t=>{
 const f=await fixture(t);
 assert.equal((await f.request(f.feed,{auth:null})).status,401);assert.equal(f.calls.length,0);
 const bad=await f.request(f.feed,{auth:'wrong-long-device-token'});assert.equal(bad.body.error.code,'DEVICE_AUTHENTICATION_REQUIRED');
 const old=await f.request(f.feed.replace('active-session','old-session'),{auth:f.token});assert.equal(old.body.error.code,'DEVICE_SESSION_SUPERSEDED');
 const count=f.calls.length;
 for(const path of [f.feed+'&channel=other',f.feed+'&extra=1',f.feed.replace('&arch=x64','')])assert.equal((await f.request(path,{auth:f.token})).body.error.code,'RELEASE_DEVICE_INPUT_INVALID');
 assert.equal(f.calls.length,count);
 const result=await f.request(f.feed,{auth:f.token});assert.equal(result.status,200);assert.equal(result.body.assigned,true);assert.equal(result.cache,'no-store');assert.equal(result.body.sourceCommit,'b'.repeat(40));
});
test('HTTP report cannot select another account/device or expose private backend diagnostics',async t=>{
 const f=await fixture(t),body={session:'active-session',channel:'stable',reportId:randomUUID(),counter:1,desiredDigest:null,phase:'pending',actualSourceCommit:null,actualReleaseDigest:null,reasonCode:null};
 assert.equal((await f.request('/devices/'+f.deviceId+'/release-status',{auth:f.token,body:{...body,accountId:'f'.repeat(64)}})).body.error.code,'RELEASE_REPORT_INVALID');assert.equal(f.calls.length,0);
 const result=await f.request('/devices/'+f.deviceId+'/release-status',{auth:f.token,body});assert.equal(result.status,200);assert.equal(result.body.accepted,true);assert.equal(f.calls[0].body.deviceId,f.deviceId);
 const refused=await f.request('/devices/'+randomUUID()+'/release-status',{auth:f.token,body});assert.equal(refused.body.error.code,'DEVICE_AUTHENTICATION_REQUIRED');assert(!JSON.stringify(refused).includes('synthetic forbidden'));
});
test('HTTP owner status explicitly labels endpoint reports as observations',async t=>{
 const f=await fixture(t);assert.equal((await f.request('/admin/releases/status?channel=stable',{auth:null})).status,401);assert.equal(f.calls.length,0);
 const result=await f.request('/admin/releases/status?channel=stable');assert.equal(result.status,200);assert.equal(result.body.deviceReports,'observations_not_attestations');assert.equal(result.body.automaticRenewal,true);assert(!JSON.stringify(result.body).includes('signature'));
});
test('HTTP exact-device offer requires owner credential and never presents a device session or writes an offer',async t=>{
 const f=await fixture(t,{releaseId:'targeted-v1-http-release',members:deviceId=>[{deviceId,platform:'win32'}]});
 const path='/admin/releases/exact-device-offer?channel=stable&deviceId='+f.deviceId+'&arch=x64';
 assert.equal((await f.request(path,{auth:null})).status,401);
 assert.equal((await f.request(path,{auth:f.token})).status,401);
 assert.equal(f.calls.length,0);
 for(const invalid of [path+'&arch=x64',path+'&session=active-session',path.replace('&arch=x64',''),path+'&path=wrong',path+'&path=releases/exact-device-offer&path=releases/exact-device-offer'])assert.equal((await f.request(invalid)).body.error.code,'RELEASE_EXACT_DEVICE_INPUT_INVALID');
 assert.equal(f.calls.length,0);
 const rewritten=await f.request(path+'&path=releases/exact-device-offer');
 assert.equal(rewritten.status,200);assert.equal(rewritten.body.prepared,true);
 assert.deepEqual(f.calls.map(call=>call.action),['status']);
 const result=await f.request(path);
 assert.equal(result.status,200);assert.equal(result.cache,'no-store');assert.equal(result.body.prepared,true);
 assert.deepEqual(JSON.parse(Buffer.from(result.body.envelope.payload,'base64')).deviceIds,[f.deviceId]);
 assert.deepEqual(f.calls.map(call=>call.action),['status','status']);
 assert(!JSON.stringify(result.body).includes('synthetic-fleet-owner-token'));
 assert(!JSON.stringify(result.body).includes('synthetic-fleet-device-token'));
 const wrong=await f.request(path.replace(f.deviceId,randomUUID()));
 assert.equal(wrong.body.error.code,'RELEASE_AUDIENCE_DENIED');
 assert.deepEqual(f.calls.map(call=>call.action),['status','status','status']);
});
