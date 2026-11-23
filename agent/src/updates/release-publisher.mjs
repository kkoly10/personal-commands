import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash,createPublicKey} from 'node:crypto';
import {signReleaseOffer,verifyReleaseOffer,verifyReleaseTree,validateWindowsRecoveryScope} from './release-offer.mjs';
import {verifyRelease} from '../installation/release-kit.mjs';
import {updateError,sha256} from './prototype-manifest.mjs';
import {ownerModeMatches} from '../state-file-platform.mjs';
import {verifyReleaseArchive} from './release-archive.mjs';

const fail=code=>{throw updateError(code);};
export async function readPublisherInput(file,maxBytes,{privateFile=false}={}){
 if(typeof file!=='string'||!path.isAbsolute(file)||!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>65536)fail('RELEASE_PUBLISHER_INPUT_INVALID');
 const before=await fs.lstat(file);if(!before.isFile()||before.isSymbolicLink()||before.size>maxBytes||privateFile&&!ownerModeMatches(before))fail('RELEASE_PUBLISHER_INPUT_INVALID');
 const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
 try{
  const opened=await handle.stat();if(!opened.isFile()||opened.size>maxBytes||opened.dev!==before.dev||opened.ino!==before.ino||opened.size!==before.size||opened.mtimeMs!==before.mtimeMs||opened.ctimeMs!==before.ctimeMs||privateFile&&!ownerModeMatches(opened))fail('RELEASE_PUBLISHER_INPUT_CHANGED');
  const buffer=Buffer.alloc(maxBytes+1);let length=0;
  while(length<buffer.length){const chunk=await handle.read(buffer,length,buffer.length-length,null);if(!chunk.bytesRead)break;length+=chunk.bytesRead;}
  const after=await handle.stat(),current=await fs.lstat(file);
  if(length>maxBytes||length!==opened.size||after.size!==opened.size||after.mtimeMs!==opened.mtimeMs||after.ctimeMs!==opened.ctimeMs||current.dev!==after.dev||current.ino!==after.ino||current.mtimeMs!==after.mtimeMs||current.ctimeMs!==after.ctimeMs||privateFile&&!ownerModeMatches(after))fail('RELEASE_PUBLISHER_INPUT_CHANGED');
  return buffer.subarray(0,length);
 }finally{await handle.close();}
}
async function archiveDigest(file){
 if(typeof file!=='string'||!path.isAbsolute(file))fail('RELEASE_ARCHIVE_PATH_INVALID');
 const before=await fs.lstat(file);if(!before.isFile()||before.isSymbolicLink()||before.size<1||before.size>512*1024*1024)fail('RELEASE_ARCHIVE_INVALID');
 const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
 try{
  const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs;
  const opened=await handle.stat();if(!opened.isFile()||!same(opened,before))fail('RELEASE_ARCHIVE_CHANGED');
  const hash=createHash('sha256'),buffer=Buffer.alloc(65536);let bytes=0;
  for(;;){const chunk=await handle.read(buffer,0,buffer.length,null);if(!chunk.bytesRead)break;bytes+=chunk.bytesRead;if(bytes>before.size)fail('RELEASE_ARCHIVE_CHANGED');hash.update(buffer.subarray(0,chunk.bytesRead));}
  const after=await handle.stat(),current=await fs.lstat(file);
  if(bytes!==before.size||!after.isFile()||!current.isFile()||current.isSymbolicLink()||!same(after,opened)||!same(current,opened))fail('RELEASE_ARCHIVE_CHANGED');
  return {bytes,sha256:hash.digest('hex')};
 }finally{await handle.close();}
}

// Consume platform builders' frozen runtime trees and archives. This creates a
// reviewable signed offer; it never uploads files, provisions trust or changes
// installed agents. Platform build/signature qualification remains separate.
export async function buildReleaseOffer(plan,{keyId,privateKey,windowsRecoveryQualified=false}){
 const windowsRecovery=plan&&validateWindowsRecoveryScope(plan);
 if(windowsRecovery&&!windowsRecoveryQualified)fail('FLEET_PUBLICATION_QUALIFICATION_REQUIRED');
 const macOnlyTargeted=typeof plan?.releaseId==='string'&&plan.releaseId.startsWith('targeted-v1-')&&plan.artifacts?.length===1&&plan.artifacts[0]?.platform==='darwin';
 if(!plan||!Array.isArray(plan.artifacts)||plan.artifacts.length>4||!macOnlyTargeted&&!windowsRecovery&&(!plan.artifacts.some(a=>a.platform==='darwin')||!plan.artifacts.some(a=>a.platform==='win32')||plan.artifacts.length<2))fail('RELEASE_BOTH_PLATFORMS_REQUIRED');
 const artifacts=[],roots=[],associations=[];
 for(const input of plan.artifacts){
  if(typeof input.runtimeRoot!=='string'||!path.isAbsolute(input.runtimeRoot)||typeof input.archivePath!=='string'||!input.archivePath.endsWith('.'+input.format))fail('RELEASE_BUILD_INPUT_INVALID');
  if(input.format!=='tar.gz')fail('RELEASE_PUBLISHER_FORMAT_UNSUPPORTED');
  const tree=await verifyRelease(input.runtimeRoot);if(tree.sourceCommit!==plan.sourceCommit)fail('RELEASE_BUILD_SOURCE_MISMATCH');
  const archive=await archiveDigest(input.archivePath);
  artifacts.push({platform:input.platform,arch:input.arch,format:input.format,url:input.url,...archive,treeDigest:tree.treeDigest,entrypoint:'src/devices/runtime-child.mjs'});roots.push(input.runtimeRoot);
 }
 const manifest={schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:plan.releaseId,sourceCommit:plan.sourceCommit,sequence:plan.sequence,channel:plan.channel,accountId:plan.accountId,deviceIds:plan.deviceIds,issuedAt:plan.issuedAt,expiresAt:plan.expiresAt,protocolVersion:plan.protocolVersion??1,stateVersion:plan.stateVersion??1,artifacts};
 const envelope=signReleaseOffer(manifest,{keyId,privateKey}),key=createPublicKey(privateKey),origins=[...new Set(artifacts.map(a=>new URL(a.url).origin))];
 for(let i=0;i<artifacts.length;i++){
  const artifact=artifacts[i],accepted=verifyReleaseOffer(envelope,{keys:new Map([[keyId,key]]),channel:manifest.channel,accountId:manifest.accountId,deviceId:manifest.deviceIds?.[0],platform:artifact.platform,arch:artifact.arch,artifactOrigins:origins});
  await verifyReleaseTree(roots[i],accepted);
  associations.push(await verifyReleaseArchive(plan.artifacts[i].archivePath,accepted));
  const repeated=await archiveDigest(plan.artifacts[i].archivePath);if(repeated.sha256!==artifact.sha256||repeated.bytes!==artifact.bytes)fail('RELEASE_ARCHIVE_CHANGED');
 }
 if(Date.now()>=manifest.expiresAt)fail('RELEASE_EXPIRED');
 return {envelope,summary:{releaseId:manifest.releaseId,sourceCommit:manifest.sourceCommit,sequence:manifest.sequence,releaseDigest:sha256(Buffer.from(envelope.payload,'base64')),publisherKeyId:keyId,publisherKeySha256:sha256(key.export({format:'der',type:'spki'})),artifacts:artifacts.map(({platform,arch,bytes,sha256,treeDigest},i)=>({platform,arch,bytes,sha256,treeDigest,archiveTreeVerified:true,platformMetadataVerified:associations[i].platformMetadataVerified})),nativePlatformVerified:false,published:false,installed:false}};
}
