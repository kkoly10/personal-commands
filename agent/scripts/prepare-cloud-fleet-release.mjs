import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {readPublisherInput} from '../src/updates/release-publisher.mjs';
import {createPublicationPlan,publicationTrust} from '../src/updates/fleet-release-publication.mjs';
import {validateWindowsProtectedReadbackConfig} from '../src/updates/windows-protected-upgrade-live.mjs';
import {verifyReleaseOffer} from '../src/updates/release-offer.mjs';
import {verifyExecutablePackage} from '../src/updates/executable-release.mjs';
import {atomicPrivateWrite} from '../src/installation/release-kit.mjs';
import {ownerModeMatches,syncDirectory} from '../src/state-file-platform.mjs';

const fail=code=>{throw Object.assign(Error(code),{code});};
const hash=value=>createHash('sha256').update(value).digest('hex');
const canonical=value=>Array.isArray(value)?'['+value.map(canonical).join(',')+']':value&&typeof value==='object'?'{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}':JSON.stringify(value);
const usage='--plan ABS --trust ABS --owner-file ABS --readback-config ABS --receipt ABS --out ABS --hub-url HTTPS_ORIGIN';
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);

async function json(file,{privateFile=false}={}){return JSON.parse((await readPublisherInput(file,65536,{privateFile})).toString('utf8'));}
async function readReceipt(file){
 try{
  const value=await json(file,{privateFile:true});
  if(!value||value.version!==1||value.kind!=='cloud-release-sign-preparation-v1'||!uuid(value.requestId)||!['pending','prepared'].includes(value.phase)||!(/^[a-f0-9]{64}$/).test(value.inputFingerprint))fail('FLEET_CLOUD_SIGN_RECEIPT_INVALID');
  const {checksum,...body}=value;if(Object.keys(body).sort().join(',')!==['version','kind','requestId','inputFingerprint','phase',...(body.phase==='prepared'?['digest']:[])].sort().join(',')||body.phase==='prepared'&&!/^[a-f0-9]{64}$/.test(body.digest)||checksum!==hash(canonical(body)))fail('FLEET_CLOUD_SIGN_RECEIPT_INVALID');
  return value;
 }catch(error){if(error.code==='ENOENT')return null;throw error;}
}
async function writeReceipt(file,value){
 const directory=path.dirname(file),stat=await fs.lstat(directory);
 if(!stat.isDirectory()||stat.isSymbolicLink()||!ownerModeMatches(stat))fail('FLEET_CLOUD_SIGN_RECEIPT_DIRECTORY_INVALID');
 const body={...value};await atomicPrivateWrite(file,JSON.stringify({...body,checksum:hash(canonical(body))})+'\n');await syncDirectory(directory);
}
async function writeEnvelope(file,envelope){
 const content=JSON.stringify(envelope,null,2)+'\n';let handle;
 try{handle=await fs.open(file,'wx',0o600);await handle.writeFile(content);await handle.sync();}
 catch(error){
  if(error.code!=='EEXIST')throw error;
  const existing=await readPublisherInput(file,65536,{privateFile:true});
  if(existing.toString('utf8')!==content)fail('FLEET_CLOUD_SIGN_OUTPUT_CONFLICT');
 }finally{await handle?.close();}
 await syncDirectory(path.dirname(file));
}
async function archiveIdentity(file,expected){
 const before=await fs.lstat(file);if(!before.isFile()||before.isSymbolicLink()||before.size<1||before.size>512*1024*1024)fail('FLEET_CLOUD_SIGN_ARCHIVE_INVALID');
 const handle=await fs.open(file,'r');
 try{
  const opened=await handle.stat();if(opened.dev!==before.dev||opened.ino!==before.ino||opened.size!==before.size)fail('FLEET_CLOUD_SIGN_ARCHIVE_CHANGED');
  const digest=createHash('sha256'),buffer=Buffer.alloc(65536);let size=0;
  for(;;){const {bytesRead}=await handle.read(buffer,0,buffer.length,null);if(!bytesRead)break;size+=bytesRead;if(size>before.size)fail('FLEET_CLOUD_SIGN_ARCHIVE_CHANGED');digest.update(buffer.subarray(0,bytesRead));}
  const after=await handle.stat(),current=await fs.lstat(file),sha256=digest.digest('hex');
  if(size!==before.size||sha256!==expected||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs||current.ino!==before.ino||current.mtimeMs!==before.mtimeMs||current.ctimeMs!==before.ctimeMs||current.isSymbolicLink())fail('FLEET_CLOUD_SIGN_ARCHIVE_CHANGED');
  return {bytes:size,sha256};
 }finally{await handle.close();}
}
async function cloudPlan(plan){
 const artifacts=[];
 for(const a of plan.artifacts){
  const verified=await verifyExecutablePackage(a.runtimeRoot,{sourceCommit:plan.sourceCommit,platform:a.platform,arch:a.arch,nativePins:a.nativePins});
  if(verified.treeDigest!==a.qualification.treeDigest)fail('FLEET_CLOUD_SIGN_QUALIFICATION_DRIFT');
  const archive=await archiveIdentity(a.archivePath,a.qualification.archiveSha256);
  artifacts.push({platform:a.platform,arch:a.arch,format:a.format,url:a.url,bytes:archive.bytes,sha256:archive.sha256,treeDigest:verified.treeDigest,qualification:a.qualification,componentBaseline:a.componentBaseline});
 }
 return {...Object.fromEntries(['releaseId','sourceCommit','sequence','channel','accountId','deviceIds','issuedAt','expiresAt'].map(key=>[key,plan[key]])),artifacts};
}
async function main(args){
 const options={};while(args.length){const key=args.shift();if(!['--plan','--trust','--owner-file','--readback-config','--receipt','--out','--hub-url'].includes(key)||!args.length||Object.hasOwn(options,key))fail('FLEET_CLOUD_SIGN_USAGE');options[key]=args.shift();}
 if(Object.keys(options).length!==7||['--plan','--trust','--owner-file','--readback-config','--receipt','--out'].some(key=>!path.isAbsolute(options[key]??'')))fail('FLEET_CLOUD_SIGN_USAGE');
 const trust=await json(options['--trust']),pinned=publicationTrust(trust),plan=createPublicationPlan(await json(options['--plan']),{trust});
 const config=validateWindowsProtectedReadbackConfig(await json(options['--readback-config']));
 const owner=await json(options['--owner-file'],{privateFile:true}),token=owner.token??owner.owner;
 let origin;try{origin=new URL(options['--hub-url']);}catch{fail('FLEET_PUBLICATION_HUB_MISMATCH');}
 if(typeof token!=='string'||token.length<24||hash(token)!==pinned.accountId||origin.origin!==pinned.hubOrigin||origin.pathname!=='/'||origin.username||origin.password||origin.search||origin.hash)fail('FLEET_PUBLICATION_HUB_MISMATCH');
 const input={plan:await cloudPlan(plan),protectedReadbackConfig:config},inputFingerprint=hash(canonical(input));
 let receipt=await readReceipt(options['--receipt']);
 if(receipt&&receipt.inputFingerprint!==inputFingerprint)fail('FLEET_CLOUD_SIGN_RECEIPT_CONFLICT');
 if(!receipt){receipt={version:1,kind:'cloud-release-sign-preparation-v1',requestId:randomUUID(),inputFingerprint,phase:'pending'};await writeReceipt(options['--receipt'],receipt);}
 const body={schemaVersion:1,requestId:receipt.requestId,...input};
 let response;
 try{response=await fetch(new URL('/admin/releases/prepare-sign',origin),{method:'POST',redirect:'error',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(310000)});}catch{fail('FLEET_CLOUD_SIGN_OUTCOME_UNKNOWN');}
 let value;try{value=await response.json();}catch{fail('FLEET_CLOUD_SIGN_OUTCOME_UNKNOWN');}
 if(!response.ok){const code=value?.error?.code;if(typeof code==='string'&&/^[A-Z][A-Z0-9_]{0,95}$/.test(code))fail(code);fail('FLEET_CLOUD_SIGN_REJECTED');}
 if(value?.prepared!==true||typeof value.digest!=='string'||!value.envelope)fail('FLEET_CLOUD_SIGN_RESPONSE_INVALID');
 for(const artifact of plan.artifacts){
  const accepted=verifyReleaseOffer(value.envelope,{...pinned,channel:plan.channel,deviceId:plan.deviceIds[0],platform:artifact.platform,arch:artifact.arch});
  if(accepted.digest!==value.digest||accepted.manifest.sourceCommit!==plan.sourceCommit||accepted.manifest.releaseId!==plan.releaseId||accepted.manifest.sequence!==plan.sequence||accepted.artifact.url!==artifact.url||accepted.artifact.sha256!==artifact.sha256||accepted.artifact.treeDigest!==artifact.treeDigest)fail('FLEET_CLOUD_SIGN_RESPONSE_INVALID');
 }
 await writeEnvelope(options['--out'],value.envelope);
 receipt={...receipt,phase:'prepared',digest:value.digest};await writeReceipt(options['--receipt'],receipt);
 console.log(JSON.stringify({prepared:true,digest:value.digest,releaseId:plan.releaseId,sourceCommit:plan.sourceCommit,sequence:plan.sequence,receipt:options['--receipt'],envelope:options['--out']}));
}
main(process.argv.slice(2)).catch(error=>{console.error(JSON.stringify({error:{code:/^[A-Z][A-Z0-9_]{0,95}$/.test(error?.code??'')?error.code:'FLEET_CLOUD_SIGN_FAILED'},usage}));process.exitCode=1;});
