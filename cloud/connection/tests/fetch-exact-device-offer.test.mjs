import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash,generateKeyPairSync,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {FleetReleases} from '../src/fleet-releases.mjs';
import {signReleaseOffer} from '../../../agent/src/updates/release-offer.mjs';
import {fetchExactDeviceOfferMain} from '../scripts/fetch-exact-device-offer.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex');
test('exact-offer CLI invokes its main through a symlink and reports invalid arguments',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-exact-offer-cli-link-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const script=fileURLToPath(new URL('../scripts/fetch-exact-device-offer.mjs',import.meta.url));
 const link=path.join(root,'fetch-exact-device-offer.mjs');
 try{await fs.symlink(script,link);}catch(error){if(process.platform==='win32'&&['EPERM','EACCES'].includes(error.code)){t.skip('file symlinks unavailable');return;}throw error;}
 const result=spawnSync(process.execPath,[link],{encoding:'utf8',timeout:15000});
 assert.equal(result.error,undefined);
 assert.equal(result.status,1);
 assert.equal(result.stdout,'');
 assert.equal(JSON.parse(result.stderr).error.code,'FLEET_EXACT_OFFER_USAGE');
});
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-exact-device-offer-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const owner='synthetic-owner-credential-only-in-private-file',hub='https://hub.example',deviceId=randomUUID(),other=randomUUID(),channel='owner-development',accountId=hash(owner),{publicKey,privateKey}=generateKeyPairSync('ed25519');
 const trust={schemaVersion:1,kind:'personal-commands-release-trust-v1',serviceOrigin:hub,channel,keys:{publisher:publicKey.export({type:'spki',format:'pem'})},artifactOrigins:[hub]};
 const artifact={platform:'darwin',arch:'arm64',format:'tar.gz',url:hub+'/releases/mac.tar.gz',bytes:128,sha256:'a'.repeat(64),treeDigest:'b'.repeat(64),entrypoint:'src/devices/runtime-child.mjs'};
 const manifest={schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'targeted-v1-cold-adoption',sourceCommit:'c'.repeat(40),sequence:9,channel,accountId,deviceIds:[deviceId,other],issuedAt:Date.now()-1000,expiresAt:Date.now()+3600000,protocolVersion:1,stateVersion:1,artifacts:[artifact]};
 const envelope=signReleaseOffer(manifest,{keyId:'publisher',privateKey}),headDigest=hash(Buffer.from(envelope.payload,'base64'));
 const service=new FleetReleases({store:{releaseRpc:async action=>{assert.equal(action,'status');return {template:{manifest,envelope,digest:headDigest},devices:[{deviceId,platform:'darwin'}]};}},accountId,keys:new Map([['publisher',publicKey]]),artifactOrigins:[hub],signer:{keyId:'publisher',privateKey}});
 const result=await service.exactDeviceOffer({channel,deviceId,arch:'arm64'});
 const ownerFile=path.join(root,'owner.json'),trustFile=path.join(root,'trust.json'),out=path.join(root,'offer.json');
 await fs.writeFile(ownerFile,JSON.stringify({url:hub,token:owner}),{mode:0o600});await fs.writeFile(trustFile,JSON.stringify(trust),{mode:0o600});
 const args=['--owner-file',ownerFile,'--trust',trustFile,'--hub',hub,'--channel',channel,'--device-id',deviceId,'--platform','darwin','--arch','arm64','--out',out];
 const fetchImpl=async(url,options)=>{assert.equal(url.pathname,'/admin/releases/exact-device-offer');assert.equal(url.searchParams.get('deviceId'),deviceId);assert.equal(options.method,'GET');assert.equal(options.headers.authorization,'Bearer '+owner);return new Response(JSON.stringify(result),{status:200,headers:{'content-type':'application/json'}});};
 return {root,owner,deviceId,result,out,args,fetchImpl,ownerFile};
}
test('private CLI verifies exact signed audience and creates a new 0600 envelope without printing credentials',async t=>{
 const f=await fixture(t),summary=await fetchExactDeviceOfferMain(f.args,{fetchImpl:f.fetchImpl});
 assert.equal(summary.digest,f.result.digest);assert.equal(summary.sourceCommit,'c'.repeat(40));
 assert.equal(summary.output,f.out);assert.equal((await fs.stat(f.out)).mode&0o777,0o600);
 assert.deepEqual(JSON.parse(await fs.readFile(f.out,'utf8')),f.result.envelope);
 assert(!JSON.stringify(summary).includes(f.owner));assert(!await fs.readFile(f.out,'utf8').then(text=>text.includes(f.owner)));
 await assert.rejects(fetchExactDeviceOfferMain(f.args,{fetchImpl:f.fetchImpl}),{code:'FLEET_EXACT_OFFER_OUTPUT_EXISTS'});
 assert.deepEqual(JSON.parse(await fs.readFile(f.out,'utf8')),f.result.envelope);
});
test('private CLI refuses wrong platform, signature, owner-file permissions and network errors without creating output',async t=>{
 const f=await fixture(t);
 await assert.rejects(fetchExactDeviceOfferMain(f.args.map(value=>value==='darwin'?'win32':value),{fetchImpl:f.fetchImpl}),{code:'FLEET_EXACT_OFFER_RESPONSE_INVALID'});
 await assert.rejects(fetchExactDeviceOfferMain(f.args,{fetchImpl:async()=>new Response(JSON.stringify({...f.result,envelope:{...f.result.envelope,signature:'A'.repeat(88)}}),{status:200})}),{code:'RELEASE_SIGNATURE_INVALID'});
 await assert.rejects(fetchExactDeviceOfferMain(f.args,{fetchImpl:async()=>new Response('{}',{status:401})}),{code:'FLEET_EXACT_OFFER_FETCH_FAILED'});
 await fs.chmod(f.ownerFile,0o644);
 await assert.rejects(fetchExactDeviceOfferMain(f.args,{fetchImpl:f.fetchImpl}),{code:'RELEASE_PUBLISHER_INPUT_INVALID'});
 await assert.rejects(fs.lstat(f.out),{code:'ENOENT'});
});
