import fs from 'node:fs/promises';
import path from 'node:path';
import {createPublicKey,randomUUID} from 'node:crypto';
import {DeviceAuthority} from '../device-authority.mjs';
import {hubRequest} from '../devices/transport.mjs';
import {verifyRelease,atomicPrivateWrite} from '../installation/release-kit.mjs';
import {verifyReleaseOffer} from '../updates/release-offer.mjs';
import {verifyExecutablePackage,verifyExecutableReleaseTree} from '../updates/executable-release.mjs';
import {canonical,sha256,updateError} from '../updates/prototype-manifest.mjs';
import {ownerModeMatches,syncDirectory} from '../state-file-platform.mjs';
import {installedHostBootstrapFile,readPrivateJson} from './bootstrap-config.mjs';
import bundledTrust from '../../protocol/fleet-release-trust.json' with {type:'json'};

const fail=code=>{throw updateError(code);};
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===keys.slice().sort().join(',');
const serviceOrigin='https://personal-commands-connection.vercel.app';
export function freshFleetTrust(value=bundledTrust){
 if(!exact(value,['schemaVersion','kind','serviceOrigin','channel','keys','artifactOrigins'])||value.schemaVersion!==1||value.kind!=='personal-commands-release-trust-v1'||value.serviceOrigin!==serviceOrigin||value.channel!=='owner-development'||!value.keys||typeof value.keys!=='object'||Array.isArray(value.keys)||Object.keys(value.keys).length<1||Object.keys(value.keys).length>8||!Array.isArray(value.artifactOrigins)||!value.artifactOrigins.length||value.artifactOrigins.some(origin=>origin!==serviceOrigin))fail('FLEET_BUNDLED_TRUST_INVALID');
 const keys=new Map();
 for(const [keyId,pem] of Object.entries(value.keys)){if(!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/.test(keyId)||typeof pem!=='string'||pem.length>4096||!pem.startsWith('-----BEGIN PUBLIC KEY-----'))fail('FLEET_BUNDLED_TRUST_INVALID');let key;try{key=createPublicKey(pem);}catch{fail('FLEET_BUNDLED_TRUST_INVALID');}if(key.asymmetricKeyType!=='ed25519')fail('FLEET_BUNDLED_TRUST_INVALID');keys.set(keyId,key);}
 return {...structuredClone(value),keys};
}
async function exists(file){try{await fs.lstat(file);return true;}catch(error){if(error.code==='ENOENT')return false;throw error;}}
async function privateDirectory(directory){
 await fs.mkdir(directory,{recursive:true,mode:0o700});let current=directory;
 for(;;){const stat=await fs.lstat(current);if(!stat.isDirectory()||stat.isSymbolicLink()||current===directory&&!ownerModeMatches(stat))fail('FLEET_FRESH_STATE_INVALID');const parent=path.dirname(current);if(parent===current)break;current=parent;}
}
async function publishBootstrap(file,value){
 await privateDirectory(path.dirname(file));
 const temporary=file+'.new-'+randomUUID(),data=JSON.stringify({...value,checksum:sha256(canonical(value))})+'\n',handle=await fs.open(temporary,'wx',0o600);
 try{try{await handle.writeFile(data);await handle.sync();}finally{await handle.close();}await fs.link(temporary,file);await syncDirectory(path.dirname(file));}
 finally{await fs.unlink(temporary).catch(error=>{if(error.code!=='ENOENT')throw error;});}
}
export const freshFleetIntentFile=connectionStateDir=>path.join(connectionStateDir,'fresh-fleet-bootstrap.json');
async function readIntent(file){
 const record=await readPrivateJson(file,{optional:true});if(!record)return null;const {checksum,...value}=record;
 if(!exact(record,['schemaVersion','kind','deviceId','connectionHash','trustDigest','channel','root','sourceCommit','treeDigest','catalogDigest','session','phase','envelope','checksum'])||checksum!==sha256(canonical(value))||value.schemaVersion!==1||value.kind!=='fresh-fleet-bootstrap-v1'||!uuid(value.deviceId)||!uuid(value.session)||!['prepared','announcing','announced','offered','configured'].includes(value.phase)||typeof value.root!=='string'||!path.isAbsolute(value.root)||!/^[a-f0-9]{40}$/.test(value.sourceCommit??'')||['connectionHash','trustDigest','treeDigest','catalogDigest'].some(key=>!/^[a-f0-9]{64}$/.test(value[key]??'')))fail('FLEET_FRESH_INTENT_INVALID');
 return value;
}
async function saveIntent(file,value){await atomicPrivateWrite(file,JSON.stringify({...value,checksum:sha256(canonical(value))})+'\n');await syncDirectory(path.dirname(file));}

// Called only after a genuinely new durable enrollment. It never grants Full,
// enrolls an administrator, rewrites an old selection or replaces a code root.
// The held real device authority excludes another running installed executor.
export async function provisionFreshFleetBootstrap({config,connectionStateDir,enrollment,installedRoot,tools,readConnection,publicTrust=bundledTrust,request=hubRequest,authorityFactory=value=>new DeviceAuthority(value),resume=false}={}){
 if(!config||config.platform!=='win32'||typeof config.stateDir!=='string'||!path.isAbsolute(config.stateDir)||typeof connectionStateDir!=='string'||!path.isAbsolute(connectionStateDir)||typeof installedRoot!=='string'||!path.isAbsolute(installedRoot)||typeof readConnection!=='function'||!Array.isArray(tools)||!tools.length||tools.length>200)fail('FLEET_FRESH_CONFIGURATION_INVALID');
 const runtimeDirectory=path.resolve(connectionStateDir,'runtime');
 if(path.resolve(config.stateDir).toLowerCase()!==runtimeDirectory.toLowerCase()||config.deviceConnectionStateDir!==undefined&&path.resolve(config.deviceConnectionStateDir).toLowerCase()!==path.resolve(connectionStateDir).toLowerCase())fail('FLEET_FRESH_CONFIGURATION_INVALID');
 for(const directory of [config.stateDir,connectionStateDir]){const relative=path.relative(path.resolve(installedRoot),path.resolve(directory)),inverse=path.relative(path.resolve(directory),path.resolve(installedRoot));if(relative===''||relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative)||inverse===''||inverse!=='..'&&!inverse.startsWith('..'+path.sep)&&!path.isAbsolute(inverse))fail('FLEET_FRESH_STATE_CODE_OVERLAP');}
 if(typeof resume!=='boolean')fail('FLEET_FRESH_CONFIGURATION_INVALID');
 if(!resume&&(enrollment?.enrolled!==true||enrollment.alreadyConnected===true||!uuid(enrollment.deviceId)))return {configured:false,skipped:true,reasonCode:'EXISTING_ENROLLMENT_UNCHANGED'};
 const file=installedHostBootstrapFile(config);
 const intentFile=freshFleetIntentFile(connectionStateDir);let intent=await readIntent(intentFile);
 if(resume&&!intent)fail('FLEET_FRESH_INTENT_REQUIRED');
 if(!resume&&intent)fail('FLEET_FRESH_RESUME_REQUIRED');
 if(await exists(file)&&!resume)return {configured:false,skipped:true,reasonCode:'EXISTING_FLEET_BOOTSTRAP_UNCHANGED'};
 if(await exists(path.join(connectionStateDir,'release-channel.json')))fail('FLEET_FRESH_PRIOR_SELECTION_EXISTS');
 const trust=freshFleetTrust(publicTrust),authority=authorityFactory(config);await authority.acquire();
 try{
  authority.assertHeld();
  if(await exists(file)&&!resume)return {configured:false,skipped:true,reasonCode:'EXISTING_FLEET_BOOTSTRAP_UNCHANGED'};
  if(await exists(path.join(connectionStateDir,'release-channel.json')))fail('FLEET_FRESH_PRIOR_SELECTION_EXISTS');
  for(const marker of [config.killSwitchFile,path.join(config.stateDir,'PRIVATE_HUMAN'),path.join(config.stateDir,'PRIVATE_REMOTE.json'),path.join(config.stateDir,'CONNECTION_PAUSED'),path.join(connectionStateDir,'CONNECTION_PAUSED')].filter(Boolean))if(await exists(marker))fail('FLEET_FRESH_OWNER_CONTROL_ACTIVE');
  const connection=await readConnection(connectionStateDir);
  if(connection?.deviceId!==(resume?intent.deviceId:enrollment.deviceId)||connection.url!==trust.serviceOrigin||typeof connection.token!=='string'||connection.token.length<24)fail('FLEET_FRESH_CONNECTION_MISMATCH');
  const verified=await verifyRelease(installedRoot);
  const executable=await verifyExecutablePackage(installedRoot,{sourceCommit:verified.sourceCommit,platform:'win32',arch:config.arch??process.arch,nativePins:null});authority.assertHeld();
  const connectionHash=sha256(canonical({url:connection.url,deviceId:connection.deviceId,tokenHash:sha256(connection.token)})),catalogDigest=sha256(canonical(tools)),trustDigest=sha256(canonical(publicTrust));
  if(intent&&(intent.connectionHash!==connectionHash||intent.trustDigest!==trustDigest||intent.channel!==trust.channel||intent.root!==executable.runtimeRoot||intent.sourceCommit!==verified.sourceCommit||intent.treeDigest!==verified.treeDigest||intent.catalogDigest!==catalogDigest))fail('FLEET_FRESH_INTENT_MISMATCH');
  // A leftover observation means this is not a pristine post-enrollment
  // setup. Never supersede a known worker session on this narrow path.
  if(await readPrivateJson(path.join(connectionStateDir,'connection-status.json'),{optional:true}))fail('FLEET_FRESH_WORKER_ALREADY_OBSERVED');
  if(!intent){intent={schemaVersion:1,kind:'fresh-fleet-bootstrap-v1',deviceId:connection.deviceId,connectionHash,trustDigest,channel:trust.channel,root:executable.runtimeRoot,sourceCommit:verified.sourceCommit,treeDigest:verified.treeDigest,catalogDigest,session:randomUUID(),phase:'prepared',envelope:null};await publishBootstrap(intentFile,intent);}
  let feed;
  if(intent.envelope){const payload=JSON.parse(Buffer.from(intent.envelope.payload,'base64'));feed={assigned:true,envelope:intent.envelope,digest:sha256(Buffer.from(intent.envelope.payload,'base64')),sequence:payload.sequence,sourceCommit:payload.sourceCommit};}
  else{
   intent={...intent,phase:'announcing'};await saveIntent(intentFile,intent);
   await request(connection,`/devices/${connection.deviceId}/announce`,{body:{hostname:config.hostname??'Personal Commands Windows',capabilities:tools.map(tool=>tool.name),tools,session:intent.session},timeoutMs:15000});authority.assertHeld();
   intent={...intent,phase:'announced'};await saveIntent(intentFile,intent);
   const query=new URLSearchParams({session:intent.session,channel:trust.channel,arch:config.arch??process.arch,protocolVersion:'1',stateVersion:'1'});
   feed=await request(connection,`/devices/${connection.deviceId}/release?${query}`,{timeoutMs:15000});authority.assertHeld();
   if(feed?.assigned!==true)throw Object.assign(updateError('FLEET_FRESH_RELEASE_PENDING'),{reasonCode:/^[A-Z][A-Z0-9_]{0,79}$/.test(feed?.reason??'')?feed.reason:'NO_RELEASE'});
  }
  let payload;try{payload=JSON.parse(Buffer.from(feed.envelope?.payload??'','base64'));}catch{fail('RELEASE_ENVELOPE_INVALID');}
  if(!/^[a-f0-9]{64}$/.test(payload.accountId??''))fail('RELEASE_ACCOUNT_MISMATCH');
  const accepted=verifyReleaseOffer(feed.envelope,{keys:trust.keys,accountId:payload.accountId,channel:trust.channel,deviceId:connection.deviceId,platform:'win32',arch:config.arch??process.arch,artifactOrigins:trust.artifactOrigins,protocolVersion:1,stateVersion:1});
  if(accepted.manifest.deviceIds.length!==1||accepted.manifest.deviceIds[0]!==connection.deviceId)fail('RELEASE_DEVICE_MISMATCH');
  if(feed.digest!==accepted.digest||feed.sequence!==accepted.manifest.sequence||feed.sourceCommit!==accepted.manifest.sourceCommit)fail('FLEET_FEED_INCONSISTENT');
  if(accepted.manifest.sourceCommit!==verified.sourceCommit||accepted.artifact.treeDigest!==verified.treeDigest)fail('FLEET_FRESH_PACKAGE_STALE');
  const tree=await verifyExecutableReleaseTree(installedRoot,accepted,{nativePins:null});authority.assertHeld();
  const initialRelease={root:tree.runtimeRoot,envelope:accepted.envelope},value={schemaVersion:1,accountId:accepted.manifest.accountId,deviceId:connection.deviceId,channel:trust.channel,keys:structuredClone(publicTrust.keys),artifactOrigins:trust.artifactOrigins,initialRelease,nativePins:null,pollIntervalMs:30000};
  intent={...intent,phase:'offered',envelope:accepted.envelope};await saveIntent(intentFile,intent);
  // Exclusive publication cannot reset an existing bootstrap or watermark.
  if(await exists(file)){const existing=await readPrivateJson(file),{checksum,...saved}=existing;if(checksum!==sha256(canonical(saved))||canonical(saved)!==canonical(value))fail('FLEET_FRESH_BOOTSTRAP_MISMATCH');}
  else await publishBootstrap(file,value);authority.assertHeld();
  intent={...intent,phase:'configured'};await saveIntent(intentFile,intent);
  return {configured:true,deviceId:connection.deviceId,sourceCommit:tree.sourceCommit,releaseDigest:accepted.digest,channel:trust.channel,fullControlChanged:false,administratorEnrollmentChanged:false,codeRootReplaced:false};
 }finally{await authority.release();}
}
