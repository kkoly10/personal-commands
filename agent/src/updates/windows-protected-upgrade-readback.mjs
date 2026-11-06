import {protectedWindowsComponentPaths} from './protected-windows-paths.mjs';

const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===keys.slice().sort().join(',');

// The caller must independently query the enrolled Windows device after the
// protected updater commits. This pure validator cannot turn a saved JSON file
// or a callback's assertion into evidence that the device is currently online.
export function createWindowsProtectedUpgradeVerifier({readInstalled}={}){
 if(typeof readInstalled!=='function')throw new TypeError('readInstalled must query the live device');
 return async function verifyProtectedUpgrade({sourceCommit,platform,arch,treeDigest,baseline,changedPaths,targetFiles}={}){
  if(platform!=='win32'||arch!=='x64'||!hex(treeDigest)||!Array.isArray(changedPaths)||!Array.isArray(targetFiles)||!baseline||!uuid(baseline.deviceId)||targetFiles.length!==protectedWindowsComponentPaths.length)return false;
  const target=new Map(targetFiles.map(row=>[row?.path,row]));
  if(target.size!==protectedWindowsComponentPaths.length||protectedWindowsComponentPaths.some(name=>{const row=target.get(name);return !exact(row,['path','sha256','size'])||!hex(row.sha256)||!Number.isSafeInteger(row.size)||row.size<1;}))return false;
  const old=new Map(baseline.files?.map(row=>[row.path,row]));
  if(old.size!==protectedWindowsComponentPaths.length||changedPaths.length<1||new Set(changedPaths).size!==changedPaths.length||changedPaths.some(name=>!protectedWindowsComponentPaths.includes(name)||old.get(name)?.sha256===target.get(name).sha256&&old.get(name)?.size===target.get(name).size))return false;
  const queryStartedAt=Date.now();
  let installed;try{installed=await readInstalled({deviceId:baseline.deviceId,sourceCommit,treeDigest});}catch{return false;}
  if(!exact(installed,['schemaVersion','kind','deviceId','observedAt','manifest','journal','files'])||installed.schemaVersion!==1||installed.kind!=='windows-protected-installed-readback-v1'||installed.deviceId!==baseline.deviceId||!Number.isSafeInteger(installed.observedAt)||installed.observedAt<queryStartedAt||installed.observedAt>Date.now()+30000)return false;
  const {manifest,journal}=installed;
  if(!exact(manifest,['sha256','previousManifestSha256','ownerSid','adminDeviceId','adminTicketVersion','processHostContractVersion'])||!hex(manifest.sha256)||!hex(manifest.previousManifestSha256)||typeof manifest.ownerSid!=='string'||manifest.ownerSid.length<4||manifest.adminDeviceId!==baseline.deviceId||manifest.adminTicketVersion!==1||manifest.processHostContractVersion!==2)return false;
  if(!exact(journal,['state','oldManifestSha256','newManifestSha256','rollbackAvailable'])||journal.state!=='committed'||journal.oldManifestSha256!==manifest.previousManifestSha256||journal.newManifestSha256!==manifest.sha256||journal.oldManifestSha256===journal.newManifestSha256||journal.rollbackAvailable!==true)return false;
  if(!Array.isArray(installed.files)||installed.files.length!==target.size)return false;
  const files=new Map(installed.files.map(row=>[row?.path,row]));
  if(files.size!==target.size)return false;
  return protectedWindowsComponentPaths.every(name=>{const row=files.get(name),expected=target.get(name);return exact(row,['path','sha256','size','administratorOwned','canonicalPath'])&&row.path===name&&row.sha256===expected.sha256&&row.size===expected.size&&row.administratorOwned===true&&row.canonicalPath===true;});
 };
}
