import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {DeviceAuthority} from '../device-authority.mjs';
import {verifyReleaseOffer} from '../updates/release-offer.mjs';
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
async function publishBootstrap(file,value){
 const temporary=file+'.new-'+randomUUID(),handle=await fs.open(temporary,'wx',0o600);
 try{
  try{await handle.writeFile(JSON.stringify({...value,checksum:sha256(canonical(value))})+'\n');await handle.sync();}finally{await handle.close();}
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
export async function provisionExistingFleetBootstrap({config,connectionStateDir,installedRoot,envelope,accountId,nativePins=null,runtimeRole=config?.runtimeRole??'desktop',readConnection,publicTrust=bundledTrust,authorityFactory=value=>new DeviceAuthority(value)}={}){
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
  if(!alreadyConfigured){await privateDirectory(path.dirname(file),{create:true});authority.assertHeld();await publishBootstrap(file,value);}
  return {configured:true,alreadyConfigured,deviceId:connection.deviceId,sourceCommit:tree.sourceCommit,releaseDigest:accepted.digest,channel:trust.channel,runtimeRole,fullControlChanged:false,administratorEnrollmentChanged:false,codeRootReplaced:false,serviceStarted:false};
 }finally{await authority.release();}
}
