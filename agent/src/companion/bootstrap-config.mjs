import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createPublicKey} from 'node:crypto';
import {canonical,sha256,updateError} from '../updates/prototype-manifest.mjs';
import {verifyReleaseOffer} from '../updates/release-offer.mjs';
import {ownerModeMatches} from '../state-file-platform.mjs';

const fail=code=>{throw updateError(code);};
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys.slice().sort().join(',');
// Same-account local state is trusted provisioning, never downloaded metadata.
// Do not silently fall back to the legacy worker if configured state is damaged.
export async function readPrivateJson(file,{maxBytes=262144,optional=false}={}){
 let handle;
 try{
  let directory=path.dirname(path.resolve(file));
  for(;;){const stat=await fs.lstat(directory);if(!stat.isDirectory()||stat.isSymbolicLink())fail('FLEET_LOCAL_STATE_INVALID');const parent=path.dirname(directory);if(parent===directory)break;directory=parent;}
  const before=await fs.lstat(file);
  if(!before.isFile()||before.isSymbolicLink()||before.size>maxBytes||!ownerModeMatches(before))fail('FLEET_LOCAL_STATE_INVALID');
  handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  const after=await handle.stat();
  if(after.dev!==before.dev||after.ino!==before.ino||after.size!==before.size||!after.isFile())fail('FLEET_LOCAL_STATE_CHANGED');
  const text=await handle.readFile('utf8');
  const final=await handle.stat();if(final.size!==after.size||final.mtimeMs!==after.mtimeMs||final.ctimeMs!==after.ctimeMs)fail('FLEET_LOCAL_STATE_CHANGED');
  try{return JSON.parse(text);}catch{fail('FLEET_LOCAL_STATE_INVALID');}
 }catch(error){if(optional&&error.code==='ENOENT')return null;throw error;}
 finally{await handle?.close();}
}
export const installedHostBootstrapFile=config=>path.join(config.stateDir,'fleet-updater','bootstrap.json');

async function defaultConnection(config,directory){
 if((config.platform??process.platform)!=='win32')return readPrivateJson(path.join(directory,'device.json'));
 const file=path.join(directory,'cloud-connection.dpapi'),stat=await fs.lstat(file);
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size>1048576)fail('FLEET_CONNECTION_INVALID');
 const {windowsHelper}=await import('../platform/windows.mjs');
 return JSON.parse(await windowsHelper('secret',await fs.readFile(file,'utf8'),['-Action','unprotect']));
}
export async function loadInstalledHostConfig(config,{readConnection=defaultConnection,readLegacyOwner}={}){
 if(!config||typeof config.stateDir!=='string'||!path.isAbsolute(config.stateDir))fail('FLEET_CONFIGURATION_INVALID');
 const file=installedHostBootstrapFile(config),raw=await readPrivateJson(file,{optional:true});
 if(raw===null)return null;
 const fields=['schemaVersion','accountId','deviceId','channel','keys','artifactOrigins','initialRelease','nativePins','pollIntervalMs','checksum'];
 if(!exact(raw,fields)&&!exact(raw,[...fields,'runtimeRole']))fail('FLEET_BOOTSTRAP_INVALID');
 const runtimeRole=raw.runtimeRole??'desktop';
 if(!['desktop','browser-only-worker'].includes(runtimeRole)||(config.platform??process.platform)==='linux'&&runtimeRole!=='browser-only-worker'||runtimeRole==='browser-only-worker'&&(config.platform??process.platform)!=='linux')fail('FLEET_RUNTIME_ROLE_INVALID');
 const {checksum,...value}=raw;
 if(checksum!==sha256(canonical(value))||raw.schemaVersion!==1||!/^[a-f0-9]{64}$/.test(raw.accountId??'')||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(raw.deviceId??'')||!/^[-A-Za-z0-9_.]{1,96}$/.test(raw.channel??'')||!Number.isSafeInteger(raw.pollIntervalMs)||raw.pollIntervalMs<15000||raw.pollIntervalMs>3600000)fail('FLEET_BOOTSTRAP_INVALID');
 if(!raw.keys||typeof raw.keys!=='object'||Array.isArray(raw.keys)||Object.keys(raw.keys).length<1||Object.keys(raw.keys).length>8)fail('FLEET_BOOTSTRAP_INVALID');
 if((config.platform??process.platform)==='darwin'){
  if(!exact(raw.nativePins,['root','files'])||typeof raw.nativePins.root!=='string'||!path.isAbsolute(raw.nativePins.root)||!Array.isArray(raw.nativePins.files)||!raw.nativePins.files.length||raw.nativePins.files.length>32||raw.nativePins.files.some(row=>!exact(row,['path','sha256','size'])||typeof row.path!=='string'||path.isAbsolute(row.path)||row.path.split(/[\\/]/).some(part=>!part||part==='.'||part==='..')||!/^[a-f0-9]{64}$/.test(row.sha256??'')||!Number.isSafeInteger(row.size)||row.size<0))fail('FLEET_NATIVE_PINS_INVALID');
 }else if(raw.nativePins!==null)fail('FLEET_NATIVE_PINS_INVALID');
 const keys=new Map();
 for(const [id,pem] of Object.entries(raw.keys)){
  if(!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/.test(id)||typeof pem!=='string'||pem.length>4096||!pem.startsWith('-----BEGIN PUBLIC KEY-----'))fail('FLEET_TRUST_INVALID');
  let key;try{key=createPublicKey(pem);}catch{fail('FLEET_TRUST_INVALID');}if(key.asymmetricKeyType!=='ed25519')fail('FLEET_TRUST_INVALID');keys.set(id,key);
 }
 if(!exact(raw.initialRelease,['root','envelope'])||typeof raw.initialRelease.root!=='string'||!path.isAbsolute(raw.initialRelease.root))fail('FLEET_BOOTSTRAP_INVALID');
 const connectionDirectory=config.deviceConnectionStateDir??path.join(config.stateDir,'devices','cloud');
 const connection=await readConnection(config,connectionDirectory);
 if(!connection||connection.deviceId!==raw.deviceId||typeof connection.token!=='string'||connection.token.length<24)fail('FLEET_CONNECTION_INVALID');
 let url;try{url=new URL(connection.url);}catch{fail('FLEET_CONNECTION_INVALID');}
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)fail('FLEET_CONNECTION_INVALID');
 const releaseTrust={keys,accountId:raw.accountId,channel:raw.channel,artifactOrigins:raw.artifactOrigins,protocolVersion:1,stateVersion:1};
 // On restart the selected release is verified by the controller's retained
 // digest. Bootstrap metadata can expire; its signature/audience still must be
 // valid. Fresh provisioning must use a current initial offer.
 const {verifyRetainedReleaseOffer}=await import('../updates/release-offer.mjs');
 const saved=await readPrivateJson(path.join(connectionDirectory,'release-channel.json'),{optional:true});
 const context={...releaseTrust,deviceId:raw.deviceId,platform:config.platform??process.platform,arch:config.arch??process.arch};
 let initialRelease=raw.initialRelease;
 if(saved?.selected){
  const {checksum:stateChecksum,...stateValue}=saved;
  if(stateChecksum!==sha256(canonical(stateValue))||saved.schemaVersion!==1||saved.accountId!==raw.accountId||saved.deviceId!==raw.deviceId||saved.channel!==raw.channel||!Number.isSafeInteger(saved.highestSequence)||saved.highestSequence<1||!/^[a-f0-9]{64}$/.test(saved.highestDigest??'')||!/^[a-f0-9]{64}$/.test(saved.selected.digest??'')||typeof saved.selected.input?.root!=='string'||!path.isAbsolute(saved.selected.input.root))fail('FLEET_SELECTED_STATE_INVALID');
  const retained=verifyRetainedReleaseOffer(saved.selected.input.envelope,context,saved.selected.digest);
  if(retained.manifest.sequence>saved.highestSequence)fail('FLEET_SELECTED_STATE_INVALID');
  initialRelease=saved.selected.input;
 }else verifyReleaseOffer(raw.initialRelease.envelope,context);
 let legacyCloudOwner;
 if((config.platform??process.platform)==='darwin')legacyCloudOwner=readLegacyOwner?await readLegacyOwner(config,connectionDirectory):await readPrivateJson(path.join(connectionDirectory,'owner.json'),{optional:true});
 if(legacyCloudOwner?.legacyClientId==='legacy-mcp'&&(typeof legacyCloudOwner.token!=='string'||sha256(legacyCloudOwner.token)!==raw.accountId||legacyCloudOwner.url!==connection.url))fail('FLEET_LEGACY_OWNER_MISMATCH');
 return {connection,stateDir:connectionDirectory,releaseTrust,initialRelease,runtimeRole,nativePins:raw.nativePins,pollIntervalMs:raw.pollIntervalMs,storageDir:path.join(config.stateDir,'fleet-updater','staging'),legacyCloudOwner,...((config.platform??process.platform)==='win32'?{bootstrapTrampolineRelease:raw.initialRelease}:{})};
}
