import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {DeviceAuthority} from '../device-authority.mjs';
import {verifyReleaseOffer,verifyRetainedReleaseOffer} from '../updates/release-offer.mjs';
import {verifyExecutableReleaseTree} from '../updates/executable-release.mjs';
import {canonical,sha256,updateError} from '../updates/prototype-manifest.mjs';
import {ownerModeMatches,syncDirectory} from '../state-file-platform.mjs';
import {installedHostBootstrapFile,readPrivateJson} from './bootstrap-config.mjs';
import {freshFleetTrust} from './fresh-fleet-bootstrap.mjs';
import bundledTrust from '../../protocol/fleet-release-trust.json' with {type:'json'};

const fail=code=>{throw updateError(code);};
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const absolute=value=>typeof value==='string'&&path.isAbsolute(value);
const samePath=(left,right,platform)=>platform==='win32'?left.toLowerCase()===right.toLowerCase():left===right;
const contains=(root,target)=>{const relative=path.relative(root,target);return relative===''||relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative);};
async function exists(file){try{await fs.lstat(file);return true;}catch(error){if(error.code==='ENOENT')return false;throw error;}}
async function privateDirectory(directory,{create=false}={}){
 if(create)await fs.mkdir(directory,{recursive:true,mode:0o700});
 let current=directory;
 for(;;){const stat=await fs.lstat(current);if(!stat.isDirectory()||stat.isSymbolicLink()||current===directory&&!ownerModeMatches(stat))fail('FLEET_EXISTING_STATE_INVALID');const parent=path.dirname(current);if(parent===current)break;current=parent;}
 return fs.realpath(directory);
}
async function assertControls(config,connectionStateDir){
 for(const marker of [config.killSwitchFile,...[config.stateDir,connectionStateDir].flatMap(directory=>['PRIVATE_HUMAN','CONNECTION_PAUSED'].map(name=>path.join(directory,name)))])if(await exists(marker))fail('FLEET_EXISTING_OWNER_CONTROL_ACTIVE');
 const remote=await readPrivateJson(path.join(config.stateDir,'PRIVATE_REMOTE.json'),{optional:true,maxBytes:4096});
 if(remote&&(remote.version!==1||typeof remote.active!=='boolean'||!Number.isSafeInteger(remote.epoch)||remote.epoch<0||remote.active))fail('FLEET_EXISTING_OWNER_CONTROL_ACTIVE');
}
async function assertNoPriorSelection(config,connectionStateDir){
 if(await exists(path.join(connectionStateDir,'release-channel.json')))fail('FLEET_EXISTING_PRIOR_SELECTION_EXISTS');
 if(await exists(path.join(connectionStateDir,'fresh-fleet-bootstrap.json')))fail('FLEET_EXISTING_FRESH_INTENT_EXISTS');
 if(await exists(path.join(connectionStateDir,'supervisor-handoff.json')))fail('FLEET_EXISTING_PRIOR_SELECTION_EXISTS');
 const updater=path.join(config.stateDir,'fleet-updater'),updaterStat=await fs.lstat(updater).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
 if(updaterStat&&(!updaterStat.isDirectory()||updaterStat.isSymbolicLink()||!ownerModeMatches(updaterStat)))fail('FLEET_EXISTING_PRIOR_SELECTION_EXISTS');
 for(const directory of [path.join(connectionStateDir,'runtime-dispatch'),path.join(connectionStateDir,'runtime-custody'),path.join(config.stateDir,'fleet-updater','staging')]){
  const stat=await fs.lstat(directory).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  if(stat&&(!stat.isDirectory()||stat.isSymbolicLink()||!ownerModeMatches(stat)||(await fs.readdir(directory)).length))fail('FLEET_EXISTING_PRIOR_SELECTION_EXISTS');
 }
}
async function matchesBootstrap(file,value){
 const saved=await readPrivateJson(file,{optional:true});if(!saved)return false;
 const {checksum,...record}=saved;
 if(checksum!==sha256(canonical(record))||canonical(record)!==canonical(value))fail('FLEET_EXISTING_BOOTSTRAP_MISMATCH');
 return true;
}
const bootstrapText=value=>JSON.stringify({...value,checksum:sha256(canonical(value))})+'\n';
async function exactPrivateBytes(file){
 let handle;
 try{
  const before=await fs.lstat(file);
  if(!before.isFile()||before.isSymbolicLink()||before.size>262144||!ownerModeMatches(before))fail('FLEET_EXISTING_BOOTSTRAP_CHANGED');
  handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  const opened=await handle.stat();
  if(!opened.isFile()||opened.dev!==before.dev||opened.ino!==before.ino||opened.size!==before.size||opened.mtimeMs!==before.mtimeMs||opened.ctimeMs!==before.ctimeMs)fail('FLEET_EXISTING_BOOTSTRAP_CHANGED');
  const bytes=await handle.readFile(),after=await handle.stat();
  if(bytes.length!==opened.size||after.dev!==opened.dev||after.ino!==opened.ino||after.size!==opened.size||after.mtimeMs!==opened.mtimeMs||after.ctimeMs!==opened.ctimeMs)fail('FLEET_EXISTING_BOOTSTRAP_CHANGED');
  return bytes;
 }finally{await handle?.close();}
}
async function publishBootstrap(file,value){
 const temporary=file+'.new-'+randomUUID(),handle=await fs.open(temporary,'wx',0o600);
 try{
  try{await handle.writeFile(bootstrapText(value));await handle.sync();}finally{await handle.close();}
  try{await fs.link(temporary,file);}catch(error){if(error.code!=='EEXIST')throw error;if(!await matchesBootstrap(file,value))fail('FLEET_EXISTING_BOOTSTRAP_MISMATCH');}
  await syncDirectory(path.dirname(file));
 }finally{await fs.unlink(temporary).catch(error=>{if(error.code!=='ENOENT')throw error;});}
}

// CLI callers use this before the ordinary configuration loader, which can
// otherwise normalize permissions or resolve an alias before refusal.
export async function assertExistingFleetDirectories({stateDir,connectionStateDir,installedRoot}={}){
 if(![stateDir,connectionStateDir,installedRoot].every(absolute))fail('FLEET_EXISTING_CONFIGURATION_INVALID');
 const state=await privateDirectory(stateDir),connectionDirectory=await privateDirectory(connectionStateDir),root=await privateDirectory(installedRoot);
 if(contains(root,state)||contains(state,root)||contains(root,connectionDirectory)||contains(connectionDirectory,root))fail('FLEET_EXISTING_STATE_CODE_OVERLAP');
 return {state,connectionDirectory,root};
}

// Explicit operator adoption of an already enrolled identity. The caller must
// retire its old OS worker first; the real device authority excludes a second
// executor. This helper never enrolls, announces, starts/stops a service, clears
// controls, manufactures fresh-enrollment intent or resets update history.
export async function provisionExistingFleetBootstrap({config,connectionStateDir,installedRoot,envelope,accountId,nativePins=null,runtimeRole=config?.runtimeRole??'desktop',readConnection,publicTrust=bundledTrust,authorityFactory=value=>new DeviceAuthority(value),publish=true}={}){
 const platform=config?.platform??process.platform,arch=config?.arch??process.arch;
 if(!config||!['win32','darwin','linux'].includes(platform)||!['x64','arm64'].includes(arch)||platform==='linux'&&arch!=='x64'||![config.stateDir,connectionStateDir,installedRoot,config.killSwitchFile].every(absolute)||typeof readConnection!=='function'||typeof accountId!=='string'||!/^[a-f0-9]{64}$/.test(accountId)||!['desktop','browser-only-worker'].includes(runtimeRole)||(platform==='linux')!==(runtimeRole==='browser-only-worker')||config.runtimeRole!==undefined&&config.runtimeRole!==runtimeRole)fail('FLEET_EXISTING_CONFIGURATION_INVALID');
 if(config.deviceConnectionStateDir!==undefined&&(!absolute(config.deviceConnectionStateDir)||!samePath(path.resolve(config.deviceConnectionStateDir),path.resolve(connectionStateDir),platform)))fail('FLEET_EXISTING_CONFIGURATION_INVALID');
 if(platform!=='darwin'&&nativePins!==null)fail('FLEET_NATIVE_PINS_INVALID');
 const publicConfig=structuredClone(publicTrust),trust=freshFleetTrust(publicConfig),offered=structuredClone(envelope);
 // Neither runtime state nor connection history may be included in the code
 // inventory, even through a different absolute spelling of the same path.
 await assertExistingFleetDirectories({stateDir:config.stateDir,connectionStateDir,installedRoot});
 const authority=authorityFactory(config);await authority.acquire();
 try{
  authority.assertHeld();await assertControls(config,connectionStateDir);await assertNoPriorSelection(config,connectionStateDir);
  const connection=await readConnection(connectionStateDir);
  if(!uuid(connection?.deviceId)||connection.url!==trust.serviceOrigin||typeof connection.token!=='string'||connection.token.length<24)fail('FLEET_EXISTING_CONNECTION_MISMATCH');
  const connectionIdentity=sha256(canonical({url:connection.url,deviceId:connection.deviceId,tokenHash:sha256(connection.token)}));
  const accepted=verifyReleaseOffer(offered,{keys:trust.keys,accountId,channel:trust.channel,deviceId:connection.deviceId,platform,arch,artifactOrigins:trust.artifactOrigins,protocolVersion:1,stateVersion:1});
  if(accepted.manifest.deviceIds.length!==1||accepted.manifest.deviceIds[0]!==connection.deviceId)fail('FLEET_EXISTING_EXACT_DEVICE_REQUIRED');
  const tree=await verifyExecutableReleaseTree(installedRoot,accepted,{nativePins});authority.assertHeld();
  const value={schemaVersion:1,accountId,deviceId:connection.deviceId,channel:trust.channel,keys:publicConfig.keys,artifactOrigins:trust.artifactOrigins,initialRelease:{root:tree.runtimeRoot,envelope:accepted.envelope},nativePins:tree.nativePins,runtimeRole,pollIntervalMs:30000};
  const file=installedHostBootstrapFile(config);
  // Re-read local identity and admission state immediately before exclusive
  // publication. Nothing in the signed offer can supply connection authority.
  const current=await readConnection(connectionStateDir);
  if(!uuid(current?.deviceId)||current.url!==trust.serviceOrigin||typeof current.token!=='string'||current.token.length<24||sha256(canonical({url:current.url,deviceId:current.deviceId,tokenHash:sha256(current.token)}))!==connectionIdentity)fail('FLEET_EXISTING_CONNECTION_CHANGED');
  authority.assertHeld();await assertControls(config,connectionStateDir);await assertNoPriorSelection(config,connectionStateDir);
  const alreadyConfigured=await matchesBootstrap(file,value);
  verifyReleaseOffer(accepted.envelope,{keys:trust.keys,accountId,channel:trust.channel,deviceId:connection.deviceId,platform,arch,artifactOrigins:trust.artifactOrigins,protocolVersion:1,stateVersion:1});
  const bootstrapSha256=sha256(bootstrapText(value));
  if(publish&&!alreadyConfigured){await privateDirectory(path.dirname(file),{create:true});authority.assertHeld();await publishBootstrap(file,value);}
  return {configured:publish||alreadyConfigured,preflight:!publish,alreadyConfigured,bootstrapSha256,deviceId:connection.deviceId,sourceCommit:tree.sourceCommit,releaseDigest:accepted.digest,treeDigest:tree.treeDigest,channel:trust.channel,runtimeRole,fullControlChanged:false,administratorEnrollmentChanged:false,codeRootReplaced:false,serviceStarted:false};
 }finally{await authority.release();}
}

// Recovery is limited to a bootstrap whose exact bytes were predicted by the
// verified preflight. Any first-party selection, dispatch, custody or staging
// history proves startup might have admitted work and forbids this rollback.
// The original bootstrap remains in an owner-only backup for audit/retry.
// A Windows caller must also stop its scheduled task and prove the same cold
// boundary before invoking this helper; it never changes a task itself.
export async function rollbackUnstartedExistingFleetBootstrap({config,connectionStateDir,installedRoot,envelope,accountId,nativePins=null,runtimeRole=config?.runtimeRole??'desktop',readConnection,publicTrust=bundledTrust,authorityFactory=value=>new DeviceAuthority(value),expectedBootstrapSha256}={}){
 const platform=config?.platform??process.platform,arch=config?.arch??process.arch;
 if(!['darwin','win32'].includes(platform)||!config||typeof readConnection!=='function'||!/^[a-f0-9]{64}$/.test(expectedBootstrapSha256??'')||!/^[a-f0-9]{64}$/.test(accountId??'')||runtimeRole!=='desktop'||(platform==='darwin'?!nativePins:nativePins!==null)||![config.stateDir,connectionStateDir,installedRoot,config.killSwitchFile].every(absolute))fail('FLEET_EXISTING_ROLLBACK_INVALID');
 await assertExistingFleetDirectories({stateDir:config.stateDir,connectionStateDir,installedRoot});
 const authority=authorityFactory(config);await authority.acquire();
 try{
  authority.assertHeld();await assertNoPriorSelection(config,connectionStateDir);
  const trust=freshFleetTrust(structuredClone(publicTrust)),connection=await readConnection(connectionStateDir);
  if(!uuid(connection?.deviceId)||connection.url!==trust.serviceOrigin||typeof connection.token!=='string'||connection.token.length<24)fail('FLEET_EXISTING_CONNECTION_MISMATCH');
  const file=installedHostBootstrapFile(config),backup=path.join(path.dirname(file),'bootstrap.rollback-'+expectedBootstrapSha256+'.json');
  const retainedFile=await exists(file)?file:await exists(backup)?backup:null;
  if(!retainedFile)fail('FLEET_EXISTING_BOOTSTRAP_MISSING');
  const retainedBytes=await exactPrivateBytes(retainedFile);
  if(sha256(retainedBytes)!==expectedBootstrapSha256)fail('FLEET_EXISTING_BOOTSTRAP_CHANGED');
  let retained;
  try{retained=JSON.parse(retainedBytes.toString('utf8'));}catch{fail('FLEET_EXISTING_BOOTSTRAP_CHANGED');}
  const {checksum,...record}=retained??{};
  if(checksum!==sha256(canonical(record))||typeof record.initialRelease?.envelope?.payload!=='string')fail('FLEET_EXISTING_BOOTSTRAP_CHANGED');
  // The digest comes from the exact, privately retained bootstrap descriptor,
  // never from a caller-supplied offer. Expiration is irrelevant to rollback.
  const offered=structuredClone(envelope),retainedDigest=sha256(Buffer.from(record.initialRelease.envelope.payload,'base64'));
  const accepted=verifyRetainedReleaseOffer(offered,{keys:trust.keys,accountId,channel:trust.channel,deviceId:connection.deviceId,platform,arch,artifactOrigins:trust.artifactOrigins,protocolVersion:1,stateVersion:1},retainedDigest);
  if(accepted.manifest.deviceIds.length!==1||accepted.manifest.deviceIds[0]!==connection.deviceId)fail('FLEET_EXISTING_EXACT_DEVICE_REQUIRED');
  const tree=await verifyExecutableReleaseTree(installedRoot,accepted,{nativePins});
  const value={schemaVersion:1,accountId,deviceId:connection.deviceId,channel:trust.channel,keys:publicTrust.keys,artifactOrigins:trust.artifactOrigins,initialRelease:{root:tree.runtimeRoot,envelope:accepted.envelope},nativePins:tree.nativePins,runtimeRole,pollIntervalMs:30000};
  if(sha256(bootstrapText(value))!==expectedBootstrapSha256)fail('FLEET_EXISTING_BOOTSTRAP_MISMATCH');
  const saved=await readPrivateJson(file,{optional:true});
  if(saved===null){const retained=await readPrivateJson(backup,{optional:true});if(retained===null)fail('FLEET_EXISTING_BOOTSTRAP_MISSING');
   const bytes=await exactPrivateBytes(backup);if(sha256(bytes)!==expectedBootstrapSha256)fail('FLEET_EXISTING_BOOTSTRAP_CHANGED');
   return {rolledBack:true,alreadyRolledBack:true,deviceId:connection.deviceId,bootstrapSha256:expectedBootstrapSha256,serviceStarted:false};
  }
  if(!await matchesBootstrap(file,value))fail('FLEET_EXISTING_BOOTSTRAP_MISMATCH');
  const bytes=await exactPrivateBytes(file);
  if(sha256(bytes)!==expectedBootstrapSha256)fail('FLEET_EXISTING_BOOTSTRAP_CHANGED');
  authority.assertHeld();await assertNoPriorSelection(config,connectionStateDir);
  try{await fs.link(file,backup);}catch(error){if(error.code!=='EEXIST')throw error;const prior=await exactPrivateBytes(backup);if(!prior.equals(bytes))fail('FLEET_EXISTING_ROLLBACK_CONFLICT');}
  const linked=await exactPrivateBytes(backup),current=await exactPrivateBytes(file);
  if(!linked.equals(bytes)||!current.equals(bytes))fail('FLEET_EXISTING_BOOTSTRAP_CHANGED');
  const finalConnection=await readConnection(connectionStateDir);
  if(finalConnection?.deviceId!==connection.deviceId||finalConnection.url!==connection.url||sha256(finalConnection.token??'')!==sha256(connection.token))fail('FLEET_EXISTING_CONNECTION_CHANGED');
  authority.assertHeld();await assertNoPriorSelection(config,connectionStateDir);
  await fs.unlink(file);await syncDirectory(path.dirname(file));
  return {rolledBack:true,alreadyRolledBack:false,deviceId:connection.deviceId,bootstrapSha256:expectedBootstrapSha256,serviceStarted:false};
 }finally{await authority.release();}
}
