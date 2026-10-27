import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import * as transport from '../src/devices/transport.mjs';
import {DeviceWorker} from '../src/devices/worker.mjs';

const cert=await fs.readFile(new URL('./fixtures/device-tls/test.crt',import.meta.url),'utf8');
const key=await fs.readFile(new URL('./fixtures/device-tls/test.key',import.meta.url),'utf8');
async function fixture(t){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-startup-reconnect-owned-'));t.after(()=>fs.rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100}));return dir;}

test('Windows hub trust includes existing system roots and default roots without modifying explicit CA pins',()=>{
 assert.equal(typeof transport.hubCertificateAuthorities,'function');
 const get=kind=>kind==='default'?['bundled-root','owner-extra-root']:['os-root','bundled-root'];
 assert.deepEqual(transport.hubCertificateAuthorities({}, {platform:'win32',getCACertificates:get}),['bundled-root','owner-extra-root','os-root']);
 for(const pinned of [cert,'',[],null])assert.equal(transport.hubCertificateAuthorities({ca:pinned},{platform:'win32',getCACertificates:()=>{throw Error('MUST_NOT_READ_SYSTEM_STORE');}}),pinned);
 assert.equal(transport.hubCertificateAuthorities({}, {platform:'darwin',getCACertificates:()=>{throw Error('MUST_NOT_CHANGE_MAC_TRUST');}}),undefined);
 assert.equal(transport.hubCertificateAuthorities({}, {platform:'win32',getCACertificates:()=>{throw Error('Owned inaccessible system store');}}),undefined,'unavailable optional OS store preserves existing default verification');
});

test('actual TLS accepts an approved root and rejects an untrusted root or wrong hostname',async t=>{
 assert.equal(typeof transport.hubCertificateAuthorities,'function');
 let authorizedRequests=0;
 const server=https.createServer({cert,key},(_req,res)=>{authorizedRequests++;res.end('verified owned TLS');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 const url='https://127.0.0.1:'+server.address().port;
 const request=options=>new Promise((resolve,reject)=>{const req=https.get(url,{...options,rejectUnauthorized:true},res=>{const authorized=res.socket.authorized;let body='';res.on('data',d=>body+=d);res.on('end',()=>resolve({body,authorized}));});req.on('error',reject);});
 const ca=transport.hubCertificateAuthorities({}, {platform:'win32',getCACertificates:kind=>kind==='system'?[cert]:[]});
 assert.deepEqual(await request({ca,servername:'personal-commands-hub'}),{body:'verified owned TLS',authorized:true});
 await assert.rejects(request({servername:'personal-commands-hub'}));
 const pinned=transport.hubCertificateAuthorities({ca:[]},{platform:'win32',getCACertificates:()=>[cert]});
 await assert.rejects(request({ca:pinned,servername:'personal-commands-hub'}),'a private-hub pin must not be supplemented by OS trust');
 await assert.rejects(request({ca,servername:'wrong-owned-host.invalid'}),{code:'ERR_TLS_CERT_ALTNAME_INVALID'});
 assert.equal(authorizedRequests,1,'rejected TLS must never dispatch HTTP requests');
});

test('a failed initial announcement retries in the same worker before polling or executing any command', {timeout:8000},async t=>{
 const stateDir=await fixture(t),effect=path.join(stateDir,'owned-effect.txt');let announcements=0,polledBeforeAnnouncement=false,effects=0,worker;
 worker=new DeviceWorker({config:{deviceId:'owned'},stateDir,announce:async()=>{announcements++;if(announcements===1)throw Object.assign(Error('Owned invalid chain'),{code:'SELF_SIGNED_CERT_IN_CHAIN'});},
 runtime:{call:async()=>{effects++;await fs.writeFile(effect,'one verified effect',{flag:'wx'});return {ok:true};}},request:async(_config,route)=>{
  if(route.includes('/poll')){if(announcements<2){polledBeforeAnnouncement=true;worker.stop();return {job:null};}worker.stop();return {job:null};}return {accepted:true};
 }});
 await worker.run();
 assert.equal(announcements,2);assert.equal(polledBeforeAnnouncement,false);assert.equal(effects,0);await assert.rejects(fs.stat(effect),{code:'ENOENT'});
 assert.equal(worker.announced,true);assert.equal(JSON.parse(await fs.readFile(path.join(stateDir,'connection-status.json'))).status,'connected');
});

test('lost announcement ACK reuses one session and does not repeat a later owned effect', {timeout:8000},async t=>{
 const stateDir=await fixture(t),effect=path.join(stateDir,'owned-effect.txt'),sessions=[];let announcements=0,polls=0,effects=0,worker;
 worker=new DeviceWorker({config:{deviceId:'owned'},stateDir,announce:async session=>{sessions.push(session);if(++announcements===1)throw Object.assign(Error('Owned ACK loss'),{code:'DEVICE_NETWORK_TIMEOUT'});},runtime:{call:async()=>{effects++;await fs.appendFile(effect,'once\n');return {ok:true};}},request:async(_config,route)=>{
  if(route.includes('/poll')){if(announcements<2){worker.stop();return {job:null};}if(++polls===1)return {job:{id:'owned',tool:'filesystem.write',args:{},principal:'a'.repeat(64),deadline:Date.now()+5000}};worker.stop();return {job:null};}return {accepted:true};
 }});
 await worker.run();assert.equal(announcements,2);assert.equal(new Set(sessions).size,1);assert.equal(effects,1);assert.equal(await fs.readFile(effect,'utf8'),'once\n');
});

test('terminal enrollment failure never polls or silently reenrolls',async t=>{
 const stateDir=await fixture(t);let announcements=0,polls=0,worker;
 worker=new DeviceWorker({config:{deviceId:'owned'},stateDir,announce:async()=>{announcements++;throw Object.assign(Error('Owned revoked enrollment'),{code:'DEVICE_AUTHENTICATION_REQUIRED'});},runtime:{},request:async()=>{polls++;worker.stop();return {job:null};}});
 await worker.run();assert.equal(announcements,1);assert.equal(polls,0);assert.equal(worker.terminalReason,'DEVICE_AUTHENTICATION_REQUIRED');
});

test('a stopped worker does not announce or perform connection work',async t=>{
 const stateDir=await fixture(t);let calls=0;const worker=new DeviceWorker({config:{deviceId:'owned'},stateDir,announce:async()=>{calls++;},runtime:{},request:async()=>{calls++;return {job:null};}});worker.stop();await worker.run();assert.equal(calls,0);
});
