import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseRemoteControlConfig, remoteControlStatus, verifiedRemoteFrameUrl} from '../src/remote-control.mjs';

const id='11111111-1111-4111-8111-111111111111';
const rawId='a'.repeat(96),wrongId='b'.repeat(96);
const config=JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',devices:{[id]:rawId}});

test('Tactical handoff uses its raw SHA384 Mesh ID and gotonode query',()=>{
 const mapped=parseRemoteControlConfig(JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',devices:{[id]:rawId}}));
 assert.equal(remoteControlStatus({id,status:'online'},mapped).url,
   `https://remote.example.test/?gotonode=${rawId}&viewmode=11&hide=31`);
});

test('workspace CSP stays same-origin until a live provider frame is qualified',async()=>{
 const config=JSON.parse(await readFile(new URL('../vercel.json',import.meta.url),'utf8'));
 for(const source of ['/app','/app/:path*']){
  const rule=config.headers.find(item=>item.source===source);
  assert(rule,source);
  const csp=rule.headers.find(header=>header.key==='Content-Security-Policy')?.value;
  assert(csp,source);
  assert.match(csp,/(?:^|;)\s*frame-src 'self'(?:;|$)/);
  assert.doesNotMatch(csp,/frame-src\s+https:|frame-src\s+\*/);
 }
});

test('remote desktop mapping is exact and carries no login credential',()=>{
 const parsed=parseRemoteControlConfig(config);
 const result=remoteControlStatus({id,status:'online'},parsed);
 assert.equal(result.state,'provider_signin_required');
 assert.equal(result.sessionVerified,false);
 assert.equal(result.launchable,true);
 assert.equal(result.url,`https://remote.example.test/?gotonode=${rawId}&viewmode=11&hide=31`);
 assert(!result.url.includes('login='));
 assert.equal(remoteControlStatus({id:'22222222-2222-4222-8222-222222222222',status:'online'},parsed).state,'not_enrolled');
 const offline=remoteControlStatus({id,status:'offline'},parsed);
 assert.equal(offline.state,'provider_signin_required');
 assert.equal(offline.pcDeviceStatus,'offline');
 assert.equal(offline.meshStatus,'unverified');
 assert.equal(offline.sessionVerified,false);
 assert.equal(offline.url,result.url);
 assert.equal(remoteControlStatus({id,status:'online'},null).state,'not_configured');
});

test('embedded viewer is opt-in and does not turn mapping into provider readiness',()=>{
 const ordinary=remoteControlStatus({id,status:'offline'},parseRemoteControlConfig(config));
 assert.equal(ordinary.embeddable,false);
 const parsed=parseRemoteControlConfig(JSON.stringify({...JSON.parse(config),embed:true}));
 const unbound=remoteControlStatus({id,status:'offline'},parsed);
 assert.equal(unbound.embeddable,false);
 assert.equal(unbound.frameStatus,'provider_session_unavailable');
 const configured=remoteControlStatus({id,status:'offline'},parsed,true);
 assert.equal(configured.embeddable,false);
 assert.equal(configured.frameStatus,'provider_session_unverified');
 assert.equal(configured.meshStatus,'unverified');
 assert.equal(configured.sessionVerified,false);
 for(const embed of ['true',1,null])assert.throws(()=>parseRemoteControlConfig(JSON.stringify({...JSON.parse(config),embed})),/REMOTE_CONTROL_CONFIG_INVALID/);
});

test('a dedicated frame redirect validates expiring provider login and the exact node',()=>{
 const parsed=parseRemoteControlConfig(JSON.stringify({...JSON.parse(config),embed:true})),now=1_000_000;
 const url=`https://remote.example.test/?login=Abcdefgh12345678%40safe&gotonode=${rawId}&viewmode=11&hide=31`;
 assert.equal(verifiedRemoteFrameUrl({id},parsed,{url,expiresAt:now+10_000},now),url);
 for(const changed of [url.replace('remote.example.test','evil.example.test'),url.replace(rawId,wrongId),url.replace('viewmode=11','viewmode=12'),url.replace('hide=31','hide=15'),url.replace('gotonode=','node='),url+'&gotonode='+rawId,url+'&hide=31',url+'&login=duplicate',url+'&redirect=https://evil.example',url.replace('login=Abcdefgh12345678%40safe&','')]){
  assert.throws(()=>verifiedRemoteFrameUrl({id},parsed,{url:changed,expiresAt:now+10_000},now),/REMOTE_FRAME_UNAVAILABLE/);
 }
 assert.throws(()=>verifiedRemoteFrameUrl({id},parsed,{url,expiresAt:now+3_600_001},now),/REMOTE_FRAME_UNAVAILABLE/);
 assert.throws(()=>verifiedRemoteFrameUrl({id:'22222222-2222-4222-8222-222222222222'},parsed,{url,expiresAt:now+10_000},now),/REMOTE_FRAME_UNAVAILABLE/);
});

test('remote desktop configuration rejects credential-bearing and executable URLs',()=>{
 for(const origin of ['http://remote.example.test','https://user:secret@remote.example.test','javascript:alert(1)','https://remote.example.test/path','https://remote.example.test/?login=secret','https://remote.example.test/#secret']){
  const value=JSON.stringify({provider:'meshcentral',origin,devices:{[id]:rawId}});
  assert.throws(()=>parseRemoteControlConfig(value),/REMOTE_CONTROL_CONFIG_INVALID/);
 }
 for(const nodeId of ['https://evil.example','node//Abcdef123456','a'.repeat(95),'g'.repeat(96),`${rawId}?login=secret`,`${rawId}/`]){
  assert.throws(()=>parseRemoteControlConfig(JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',devices:{[id]:nodeId}})),/REMOTE_CONTROL_CONFIG_INVALID/);
 }
 assert.throws(()=>parseRemoteControlConfig('not-json'),/REMOTE_CONTROL_CONFIG_INVALID/);
 assert.throws(()=>parseRemoteControlConfig(JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',devices:{[id]:rawId},loginToken:'SECRET'})),/REMOTE_CONTROL_CONFIG_INVALID/);
});
