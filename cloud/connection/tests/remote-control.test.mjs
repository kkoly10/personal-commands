import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {parseRemoteControlConfig, remoteControlStatus, verifiedRemoteFrameUrl} from '../src/remote-control.mjs';
import {safeRemoteControlUrl, safeMeshPortalUrl} from '../public/app/model.mjs';

const id='11111111-1111-4111-8111-111111111111';
const rawId='a'.repeat(96),wrongId='b'.repeat(96);
const meshSuffix='A'.repeat(62)+'@$';
const meshId='node//'+meshSuffix;
const config=JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',devices:{[id]:rawId}});

test('Tactical handoff uses its raw SHA384 Mesh ID and gotonode query',()=>{
 const mapped=parseRemoteControlConfig(JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',devices:{[id]:rawId}}));
 assert.equal(remoteControlStatus({id,status:'online'},mapped).url,
   `https://remote.example.test/?gotonode=${rawId}&viewmode=11&hide=31`);
});

test('standalone default-domain MeshCentral handoff uses the canonical encoded node suffix',()=>{
 const parsed=parseRemoteControlConfig(JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',devices:{[id]:meshId}}));
 const result=remoteControlStatus({id,status:'offline'},parsed);
 assert.equal(result.url,`https://remote.example.test/?gotonode=${encodeURIComponent(meshSuffix)}&viewmode=11&hide=31`);
 assert.equal(result.pcDeviceStatus,'offline');
 assert.equal(result.meshStatus,'unverified');
 assert.equal(result.sessionVerified,false);
 const now=1_000_000;
 const url=`https://remote.example.test/?gotonode=${encodeURIComponent(meshSuffix)}&viewmode=11&hide=31&login=Abcdefgh12345678safe`;
 assert.equal(verifiedRemoteFrameUrl({id}, {...parsed,embed:true}, {url,expiresAt:now+10_000},now),url);
 for(const changed of [url.replace(encodeURIComponent(meshSuffix),encodeURIComponent('B'+meshSuffix.slice(1))),url.replace('gotonode=','node='),url+'&gotonode='+encodeURIComponent(meshSuffix)]) {
  assert.throws(()=>verifiedRemoteFrameUrl({id},{...parsed,embed:true},{url:changed,expiresAt:now+10_000},now),/REMOTE_FRAME_UNAVAILABLE/);
 }
});

test('independent SHA384 node encodings round-trip through the server and PWA handoff validators',()=>{
 for(let index=0;index<64;index++){
  const suffix=createHash('sha384').update(`owned-mesh-fixture-${index}`).digest('base64').replaceAll('+','@').replaceAll('/','$');
  assert.equal(suffix.length,64);
  const parsed=parseRemoteControlConfig(JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',devices:{[id]:'node//'+suffix}}));
  const url=remoteControlStatus({id,status:'offline'},parsed).url;
  assert.equal(new URL(url).searchParams.get('gotonode'),suffix);
  assert.equal(safeRemoteControlUrl(url),url);
  assert.equal(safeRemoteControlUrl(url.replace('gotonode=','gotonode=node%2F%2F')),null);
 }
});

test('one Mesh node cannot be assigned to two computers through raw-hex and encoded aliases',()=>{
 const other='22222222-2222-4222-8222-222222222222';
 for(let index=0;index<64;index++){
  const raw=createHash('sha384').update(`cross-format-node-${index}`).digest('hex');
  const suffix=Buffer.from(raw,'hex').toString('base64').replaceAll('+','@').replaceAll('/','$');
  const devices={[id]:raw,[other]:'node//'+suffix};
  assert.throws(()=>parseRemoteControlConfig(JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',devices})),/REMOTE_CONTROL_CONFIG_INVALID/);
  const reversed={[id]:'node//'+suffix,[other]:raw.toUpperCase()};
  assert.throws(()=>parseRemoteControlConfig(JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',devices:reversed})),/REMOTE_CONTROL_CONFIG_INVALID/);
 }
});

test('device UUID case aliases cannot silently replace an exact mapping',()=>{
 const lower='a1111111-b111-4111-8111-111111111111',upper=lower.toUpperCase();
 const single=parseRemoteControlConfig(JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',devices:{[upper]:rawId}}));
 assert.equal(single.devices[lower],rawId);
 const devices={[lower]:rawId,[upper]:wrongId};
 assert.throws(()=>parseRemoteControlConfig(JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',devices})),/REMOTE_CONTROL_CONFIG_INVALID/);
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
 assert.equal(result.providerPortalUrl,'https://remote.example.test/');
 assert(!result.url.includes('login='));
 const unbound=remoteControlStatus({id:'22222222-2222-4222-8222-222222222222',status:'online'},parsed);
 assert.equal(unbound.state,'not_enrolled');
 assert.equal(unbound.launchable,false);
 assert.equal(unbound.url,undefined);
 assert.equal(unbound.providerPortalUrl,'https://remote.example.test/');
 assert.equal(safeMeshPortalUrl(unbound.providerPortalUrl),unbound.providerPortalUrl);
 const offline=remoteControlStatus({id,status:'offline'},parsed);
 assert.equal(offline.state,'provider_signin_required');
 assert.equal(offline.pcDeviceStatus,'offline');
 assert.equal(offline.meshStatus,'unverified');
 assert.equal(offline.sessionVerified,false);
 assert.equal(offline.url,result.url);
 const absent=remoteControlStatus({id,status:'online'},null);
 assert.equal(absent.state,'not_configured');
 assert.equal(absent.providerPortalUrl,undefined);
});

test('manual provider portal never accepts scripts, credentials, node hints or login tokens',()=>{
 assert.equal(safeMeshPortalUrl('https://remote.example.test/'),'https://remote.example.test/');
 for(const value of ['javascript:alert(1)','http://remote.example.test/','https://user:secret@remote.example.test/',
  'https://remote.example.test/?gotonode='+rawId,'https://remote.example.test/?login=secret',
  'https://remote.example.test/path','https://remote.example.test/#token','https://remote.example.test/%2F'])
  assert.equal(safeMeshPortalUrl(value),null,value);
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
 for(const nodeId of ['https://evil.example','node//Abcdef123456','node/domain/'+meshSuffix,meshSuffix,'node//'+meshSuffix.replace('@','+'),'node//'+meshSuffix+'/', 'a'.repeat(95),'g'.repeat(96),`${rawId}?login=secret`,`${rawId}/`]){
  assert.throws(()=>parseRemoteControlConfig(JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',devices:{[id]:nodeId}})),/REMOTE_CONTROL_CONFIG_INVALID/);
 }
 assert.throws(()=>parseRemoteControlConfig('not-json'),/REMOTE_CONTROL_CONFIG_INVALID/);
 assert.throws(()=>parseRemoteControlConfig(JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',devices:{[id]:rawId},loginToken:'SECRET'})),/REMOTE_CONTROL_CONFIG_INVALID/);
 const other='22222222-2222-4222-8222-222222222222';
 for(const duplicated of [rawId.toUpperCase(),meshId]) {
  const first=duplicated===meshId?meshId:rawId;
  assert.throws(()=>parseRemoteControlConfig(JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',devices:{[id]:first,[other]:duplicated}})),/REMOTE_CONTROL_CONFIG_INVALID/);
 }
});
