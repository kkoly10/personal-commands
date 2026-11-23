// Real package metadata, separate from the deliberately localhost-only fixture
// protocol. Trust roots and audience are supplied by the enrolled host, never
// by an offered release. Nothing in this module activates or executes a package.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID,sign,verify} from 'node:crypto';
import {canonical,sha256,updateError} from './prototype-manifest.mjs';
import {verifyRelease} from '../installation/release-kit.mjs';

const fail=code=>{throw updateError(code);};
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===keys.slice().sort().join(',');
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/.test(value);
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const freeze=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;};
const verifiedOffers=new WeakSet();
const retainedOffers=new WeakSet();
export const isWindowsRecoveryReleaseId=value=>typeof value==='string'&&value.startsWith('targeted-v1-windows-recovery-');
export function validateWindowsRecoveryScope({releaseId,channel,deviceIds,artifacts}){
 if(!isWindowsRecoveryReleaseId(releaseId))return false;
 if(releaseId==='targeted-v1-windows-recovery-'||channel!=='owner-development'||!Array.isArray(deviceIds)||deviceIds.length!==1||
  typeof deviceIds[0]!=='string'||!(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/).test(deviceIds[0])||
  !Array.isArray(artifacts)||artifacts.length!==1||artifacts[0]?.platform!=='win32'||artifacts[0].arch!=='x64'||artifacts[0].format!=='tar.gz')fail('RELEASE_WINDOWS_RECOVERY_SCOPE_INVALID');
 return true;
}
function decode(value,max){if(typeof value!=='string'||value.length>max||value.length%4||!/^[A-Za-z0-9+/]*={0,2}$/.test(value))fail('RELEASE_ENVELOPE_INVALID');const bytes=Buffer.from(value,'base64');if(bytes.toString('base64')!==value)fail('RELEASE_ENVELOPE_INVALID');return bytes;}
export function signReleaseOffer(manifest,{keyId,privateKey}){
 if(!id(keyId)||privateKey?.asymmetricKeyType!=='ed25519')fail('RELEASE_SIGNER_INVALID');
 const payload=Buffer.from(canonical(manifest));if(payload.length>65536)fail('RELEASE_METADATA_INVALID');
 return {keyId,payload:payload.toString('base64'),signature:sign(null,payload,privateKey).toString('base64')};
}
function verifyOffer(envelope,context,retainedDigest=null){
 if(!exact(envelope,['keyId','payload','signature'])||!id(envelope.keyId))fail('RELEASE_ENVELOPE_INVALID');
 const key=context.keys?.get(envelope.keyId);if(key?.asymmetricKeyType!=='ed25519')fail('RELEASE_SIGNER_UNTRUSTED');
 const bytes=decode(envelope.payload,88000),signature=decode(envelope.signature,88);
 if(bytes.length>65536||signature.length!==64||!verify(null,bytes,key,signature))fail('RELEASE_SIGNATURE_INVALID');
 const digest=sha256(bytes);if(retainedDigest!==null&&(!hex(retainedDigest)||digest!==retainedDigest))fail('RELEASE_RETAINED_DIGEST_MISMATCH');
 let manifest;try{const text=bytes.toString('utf8');manifest=JSON.parse(text);if(!Buffer.from(text).equals(bytes)||canonical(manifest)!==text)fail('RELEASE_METADATA_INVALID');}catch{fail('RELEASE_METADATA_INVALID');}
 if(!exact(manifest,['schemaVersion','kind','releaseId','sourceCommit','sequence','channel','accountId','deviceIds','issuedAt','expiresAt','protocolVersion','stateVersion','artifacts'])||manifest.schemaVersion!==1||manifest.kind!=='personal-commands-runtime-v1'||!id(manifest.releaseId)||typeof manifest.sourceCommit!=='string'||!/^[a-f0-9]{40}$/.test(manifest.sourceCommit)||!Number.isSafeInteger(manifest.sequence)||manifest.sequence<1)fail('RELEASE_METADATA_INVALID');
 if(!id(manifest.channel)||manifest.channel!==context.channel)fail('RELEASE_CHANNEL_MISMATCH');
 if(!id(manifest.accountId)||manifest.accountId!==context.accountId)fail('RELEASE_ACCOUNT_MISMATCH');
 if(!Array.isArray(manifest.deviceIds)||!manifest.deviceIds.length||manifest.deviceIds.length>128||!manifest.deviceIds.every(id)||new Set(manifest.deviceIds).size!==manifest.deviceIds.length||!manifest.deviceIds.includes(context.deviceId))fail('RELEASE_DEVICE_MISMATCH');
 const now=context.now??Date.now();
 if(!Number.isSafeInteger(now)||!Number.isSafeInteger(manifest.issuedAt)||!Number.isSafeInteger(manifest.expiresAt)||manifest.issuedAt<0||manifest.expiresAt<=manifest.issuedAt||manifest.expiresAt-manifest.issuedAt>604800000||retainedDigest===null&&(manifest.issuedAt>now+60000||manifest.expiresAt<=now))fail('RELEASE_EXPIRED');
 if(manifest.protocolVersion!==(context.protocolVersion??1)||manifest.stateVersion!==(context.stateVersion??1))fail('RELEASE_COMPATIBILITY_BLOCKED');
 if(!Array.isArray(manifest.artifacts)||!manifest.artifacts.length||manifest.artifacts.length>4)fail('RELEASE_METADATA_INVALID');
 validateWindowsRecoveryScope(manifest);
 const origins=context.artifactOrigins;if(!Array.isArray(origins)||!origins.length||origins.some(origin=>{try{const url=new URL(origin);return url.protocol!=='https:'||url.origin!==origin;}catch{return true;}}))fail('RELEASE_TRUST_CONFIG_INVALID');
 const targets=new Set();
 for(const artifact of manifest.artifacts){
  if(!exact(artifact,['platform','arch','format','url','bytes','sha256','treeDigest','entrypoint'])||!['darwin','win32','linux'].includes(artifact.platform)||!['x64','arm64'].includes(artifact.arch)||artifact.platform==='linux'&&artifact.arch!=='x64'||!['tar.gz','zip'].includes(artifact.format)||!hex(artifact.sha256)||!hex(artifact.treeDigest)||!Number.isSafeInteger(artifact.bytes)||artifact.bytes<1||artifact.bytes>512*1024*1024||artifact.entrypoint!=='src/devices/runtime-child.mjs'||typeof artifact.url!=='string'||artifact.url.length>2048)fail('RELEASE_ARTIFACT_INVALID');
  let url;try{url=new URL(artifact.url);}catch{fail('RELEASE_ARTIFACT_INVALID');}
  if(url.protocol!=='https:'||!origins.includes(url.origin)||url.href!==artifact.url||url.username||url.password||url.search||url.hash||!url.pathname.endsWith('.'+artifact.format))fail('RELEASE_ARTIFACT_ORIGIN_DENIED');
  const target=artifact.platform+'/'+artifact.arch;if(targets.has(target))fail('RELEASE_ARTIFACT_AMBIGUOUS');targets.add(target);
 }
 const artifact=manifest.artifacts.find(a=>a.platform===(context.platform??process.platform)&&a.arch===(context.arch??process.arch));if(!artifact)fail('RELEASE_PLATFORM_UNSUPPORTED');
 if(context.highestSequence!==undefined){if(!Number.isSafeInteger(context.highestSequence)||context.highestSequence<0)fail('RELEASE_TRUST_CONFIG_INVALID');if(retainedDigest===null&&manifest.sequence<context.highestSequence)fail('RELEASE_DOWNGRADE_REJECTED');if(retainedDigest===null&&manifest.sequence===context.highestSequence&&digest!==context.highestDigest)fail('RELEASE_EQUIVOCATION_REJECTED');}
 const accepted=freeze({manifest,artifact,digest,envelope:{...envelope}});verifiedOffers.add(accepted);if(retainedDigest!==null)retainedOffers.add(accepted);return accepted;
}
export const verifyReleaseOffer=(envelope,context)=>verifyOffer(envelope,context);
// Check an existing module-private verification capability before a helper
// allocates state or reads offered bytes. This never brands caller metadata.
export function assertVerifiedReleaseOffer(accepted){
 if(!verifiedOffers.has(accepted))fail('RELEASE_VERIFICATION_REQUIRED');
 if(!retainedOffers.has(accepted)&&accepted.manifest.expiresAt<=Date.now())fail('RELEASE_EXPIRED');
 return accepted;
}
// This digest must come from the bridge's private previously active descriptor,
// never from manifest instructions. It does not lower the channel watermark.
export const verifyRetainedReleaseOffer=(envelope,context,expectedDigest)=>{if(!hex(expectedDigest))fail('RELEASE_RETAINED_DIGEST_MISMATCH');return verifyOffer(envelope,context,expectedDigest);};

export async function verifyReleaseTree(root,accepted){
 if(!verifiedOffers.has(accepted))fail('RELEASE_VERIFICATION_REQUIRED');
 if(!retainedOffers.has(accepted)&&accepted.manifest.expiresAt<=Date.now())fail('RELEASE_EXPIRED');
 const verified=await verifyRelease(root),artifact=accepted.artifact;
 if(verified.sourceCommit!==accepted.manifest.sourceCommit||verified.treeDigest!==artifact.treeDigest)fail('RELEASE_CONTENT_MISMATCH');
 if(await fs.lstat(path.join(root,'.env')).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;}))fail('RELEASE_UNEXPECTED_CONFIG');
 const childPath=path.join(await fs.realpath(root),artifact.entrypoint),stat=await fs.lstat(childPath);
 if(!stat.isFile()||stat.isSymbolicLink()||!stat.size)fail('RELEASE_ENTRYPOINT_INVALID');
 if(!retainedOffers.has(accepted)&&accepted.manifest.expiresAt<=Date.now())fail('RELEASE_EXPIRED');
 return {childPath,runtimeRoot:await fs.realpath(root),releaseDigest:accepted.digest,sourceCommit:verified.sourceCommit,treeDigest:verified.treeDigest};
}
export function createReleaseTreeVerifier(contextOrRead){
 return async(input,{purpose='stage',expectedReleaseDigest}={})=>{
  if(!input||typeof input.root!=='string'||!path.isAbsolute(input.root)||!['stage','activation','rollback'].includes(purpose))fail('RELEASE_SELECTION_INVALID');
  const context=typeof contextOrRead==='function'?await contextOrRead():contextOrRead;
  const accepted=purpose==='rollback'?verifyRetainedReleaseOffer(input.envelope,context,expectedReleaseDigest):verifyReleaseOffer(input.envelope,context);
  if(expectedReleaseDigest!==undefined&&accepted.digest!==expectedReleaseDigest)fail('RELEASE_RETAINED_DIGEST_MISMATCH');
  return verifyReleaseTree(input.root,accepted);
 };
}

export async function stageReleaseArtifact(accepted,{directory,fetchImpl=fetch,signal}={}){
 // Reparse the digest-bound immutable accepted value rather than accepting a
 // separate caller-selected URL/hash. This function only downloads bytes.
 if(!verifiedOffers.has(accepted))fail('RELEASE_VERIFICATION_REQUIRED');
 if(retainedOffers.has(accepted))fail('RELEASE_RETAINED_NOT_STAGABLE');
 if(accepted.manifest.expiresAt<=Date.now())fail('RELEASE_EXPIRED');
 const root=await fs.realpath(directory),stat=await fs.lstat(directory);if(!stat.isDirectory()||stat.isSymbolicLink())fail('RELEASE_STAGE_DIRECTORY_INVALID');
 const artifact=accepted.artifact,file=path.join(root,artifact.sha256+'.'+artifact.format),temporary=file+'.partial-'+randomUUID();
 let handle;
 try{
  handle=await fs.open(temporary,'wx',0o600);const response=await fetchImpl(artifact.url,{redirect:'error',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(120000)]):AbortSignal.timeout(120000)});
  if(!response.ok||!response.body)fail('RELEASE_DOWNLOAD_FAILED');
  const reader=response.body.getReader(),hash=createHash('sha256');let size=0;
  try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>artifact.bytes)fail('RELEASE_ARTIFACT_SIZE_INVALID');hash.update(part.value);await handle.writeFile(part.value);}}finally{await reader.cancel().catch(()=>{});}
  if(size!==artifact.bytes||hash.digest('hex')!==artifact.sha256)fail('RELEASE_ARTIFACT_CORRUPT');
  await handle.sync();await handle.close();handle=null;
  if(accepted.manifest.expiresAt<=Date.now())fail('RELEASE_EXPIRED');
  try{await fs.link(temporary,file);}catch(error){if(error.code!=='EEXIST')throw error;fail('RELEASE_ARTIFACT_ALREADY_STAGED');}
  return {file,bytes:size,sha256:artifact.sha256,releaseDigest:accepted.digest,sourceCommit:accepted.manifest.sourceCommit,executed:false};
 }finally{await handle?.close();await fs.unlink(temporary).catch(error=>{if(error.code!=='ENOENT')throw error;});}
}
