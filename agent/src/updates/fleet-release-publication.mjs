import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash,createPublicKey,randomUUID} from 'node:crypto';
import {buildReleaseOffer} from './release-publisher.mjs';
import {verifyReleaseOffer,verifyRetainedReleaseOffer,isWindowsRecoveryReleaseId,validateWindowsRecoveryScope} from './release-offer.mjs';
import {verifyExecutablePackage} from './executable-release.mjs';
import {canonical,sha256,updateError} from './prototype-manifest.mjs';
import {atomicPrivateWrite} from '../installation/release-kit.mjs';
import {ownerModeMatches,syncDirectory} from '../state-file-platform.mjs';
import {hubRequest} from '../devices/transport.mjs';
import {protectedWindowsComponentPaths} from './protected-windows-paths.mjs';
export {protectedWindowsComponentPaths} from './protected-windows-paths.mjs';

const fail=code=>{throw updateError(code);};
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/.test(value);
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const source=value=>typeof value==='string'&&/^[a-f0-9]{40}$/.test(value);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===keys.slice().sort().join(',');
export const fleetPublicationHubOrigin='https://personal-commands-connection.vercel.app';
const supervisorFiles=['src/companion/supervisor-entry.mjs','src/companion/supervisor-bootstrap.mjs','src/companion/supervisor-handoff.mjs','src/companion/installed-host.mjs','src/companion/bootstrap-config.mjs','src/companion/fleet-updater.mjs','apps/mcp-http/src/index.mjs','apps/mcp-http/src/shutdown.mjs','apps/mcp-stdio/src/index.mjs'];
const browserSupervisorFiles=[...supervisorFiles.filter(name=>!name.startsWith('apps/')),'src/companion/browser-installed-entry.mjs','src/devices/browser-hosted-runtime.mjs'];
const windowsRecoveryFiles=[
 'scripts/coordinate-windows-cold-recovery.ps1',
 'scripts/recover-windows-custody.mjs',
 'scripts/repair-offline-fleet.mjs',
 'src/companion/windows-offline-fleet-repair.mjs',
 'src/companion/windows-cold-boundary.mjs',
 'src/platform/windows-cold-boundary.ps1',
 'src/platform/windows-offline-coordinator-proof.ps1',
 'native/windows/launch-device.ps1',
 'native/windows/device-lifecycle.ps1',
 'native/windows/process-job.ps1'
];

export function publicationTrust(input){
 if(!input||input.schemaVersion!==1||!id(input.keyId)||!hex(input.accountId)||typeof input.publicKey!=='string'||!input.publicKey.startsWith('-----BEGIN PUBLIC KEY-----')||input.publicKey.length>4096||!Array.isArray(input.artifactOrigins)||!input.artifactOrigins.length||input.artifactOrigins.length>8)fail('FLEET_PUBLICATION_TRUST_INVALID');
 let key;try{key=createPublicKey(input.publicKey);}catch{fail('FLEET_PUBLICATION_TRUST_INVALID');}
 const fingerprint=sha256(key.export({type:'spki',format:'der'}));
 if(key.asymmetricKeyType!=='ed25519'||input.publicKeySha256!==undefined&&input.publicKeySha256!==fingerprint)fail('FLEET_PUBLICATION_TRUST_INVALID');
 for(const origin of [...input.artifactOrigins,input.hubOrigin??fleetPublicationHubOrigin]){let url;try{url=new URL(origin);}catch{fail('FLEET_PUBLICATION_TRUST_INVALID');}if(url.protocol!=='https:'||url.origin!==origin)fail('FLEET_PUBLICATION_TRUST_INVALID');}
 return {keyId:input.keyId,key,keys:new Map([[input.keyId,key]]),accountId:input.accountId,artifactOrigins:[...input.artifactOrigins],hubOrigin:input.hubOrigin??fleetPublicationHubOrigin,channel:input.channel??null};
}

// This validates local authoring metadata only. It grants no endpoint authority
// and does not treat a qualification receipt as a cryptographic attestation.
export function createPublicationPlan(input,{trust}={}){
 const pinned=publicationTrust(trust);
 if(!exact(input,['releaseId','sourceCommit','sequence','channel','accountId','deviceIds','issuedAt','expiresAt','artifacts'])||!id(input.releaseId)||!source(input.sourceCommit)||!Number.isSafeInteger(input.sequence)||input.sequence<1||!id(input.channel)||pinned.channel!==null&&input.channel!==pinned.channel||input.accountId!==pinned.accountId||!Number.isSafeInteger(input.issuedAt)||!Number.isSafeInteger(input.expiresAt)||input.issuedAt<0||input.expiresAt<=input.issuedAt||input.expiresAt-input.issuedAt>604800000)fail('FLEET_PUBLICATION_PLAN_INVALID');
 if(!Array.isArray(input.deviceIds)||!input.deviceIds.length||input.deviceIds.length>128||!input.deviceIds.every(uuid)||new Set(input.deviceIds).size!==input.deviceIds.length)fail('FLEET_PUBLICATION_AUDIENCE_INVALID');
 const windowsRecovery=validateWindowsRecoveryScope(input);
 const macOnlyTargeted=input.releaseId.startsWith('targeted-v1-')&&input.artifacts?.length===1&&input.artifacts[0]?.platform==='darwin';
 if(!Array.isArray(input.artifacts)||input.artifacts.length>4||!macOnlyTargeted&&!windowsRecovery&&(!input.artifacts.some(a=>a.platform==='darwin')||!input.artifacts.some(a=>a.platform==='win32')||input.artifacts.length<2))fail('RELEASE_BOTH_PLATFORMS_REQUIRED');
 const targets=new Set();
 for(const artifact of input.artifacts){
  if(!exact(artifact,['platform','arch','format','url','runtimeRoot','archivePath','nativePins','componentBaseline','qualification'])||!['darwin','win32','linux'].includes(artifact.platform)||!['x64','arm64'].includes(artifact.arch)||artifact.platform==='linux'&&artifact.arch!=='x64'||artifact.format!=='tar.gz'||typeof artifact.runtimeRoot!=='string'||!path.isAbsolute(artifact.runtimeRoot)||typeof artifact.archivePath!=='string'||!path.isAbsolute(artifact.archivePath)||!artifact.archivePath.endsWith('.tar.gz'))fail('FLEET_PUBLICATION_ARTIFACT_INVALID');
  let url;try{url=new URL(artifact.url);}catch{fail('RELEASE_ARTIFACT_ORIGIN_DENIED');}
  if(!pinned.artifactOrigins.includes(url.origin)||url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.href!==artifact.url||!url.pathname.endsWith('.tar.gz'))fail('RELEASE_ARTIFACT_ORIGIN_DENIED');
  const target=artifact.platform+'/'+artifact.arch;if(targets.has(target))fail('RELEASE_ARTIFACT_AMBIGUOUS');targets.add(target);
  const q=artifact.qualification;
  if(!exact(q,['schemaVersion','kind','sourceCommit','platform','arch','treeDigest','archiveSha256','result','checks'])||q.schemaVersion!==1||q.kind!=='local-fleet-release-qualification-v1'||q.sourceCommit!==input.sourceCommit||q.platform!==artifact.platform||q.arch!==artifact.arch||!hex(q.treeDigest)||!hex(q.archiveSha256)||q.result!=='passed'||!Number.isSafeInteger(q.checks)||q.checks<1)fail('FLEET_PUBLICATION_QUALIFICATION_REQUIRED');
  if(artifact.platform!=='darwin'&&artifact.nativePins!==null)fail('FLEET_PUBLICATION_NATIVE_PINS_INVALID');
  if(artifact.platform==='win32'){
   const baseline=artifact.componentBaseline;
   if(!exact(baseline,['schemaVersion','kind','deviceId','sourceCommit','files'])||baseline.schemaVersion!==1||baseline.kind!=='installed-protected-components-v1'||!uuid(baseline.deviceId)||!input.deviceIds.includes(baseline.deviceId)||!source(baseline.sourceCommit)||!Array.isArray(baseline.files)||baseline.files.length!==protectedWindowsComponentPaths.length||new Set(baseline.files.map(row=>row.path)).size!==protectedWindowsComponentPaths.length||baseline.files.some(row=>!exact(row,['path','sha256','size'])||!protectedWindowsComponentPaths.includes(row.path)||!hex(row.sha256)||!Number.isSafeInteger(row.size)||row.size<1))fail('FLEET_PROTECTED_COMPONENT_BASELINE_REQUIRED');
  }else if(artifact.componentBaseline!==null)fail('FLEET_PROTECTED_COMPONENT_BASELINE_INVALID');
 }
 return structuredClone(input);
}

async function archiveHash(file){
 const before=await fs.lstat(file);if(!before.isFile()||before.isSymbolicLink()||before.size<1||before.size>512*1024*1024)fail('RELEASE_ARCHIVE_INVALID');
 const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
 const identity=s=>[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join(':');
 try{const opened=await handle.stat();if(identity(opened)!==identity(before))fail('RELEASE_ARCHIVE_CHANGED');const hash=createHash('sha256'),buffer=Buffer.alloc(65536);let size=0;for(;;){const {bytesRead}=await handle.read(buffer,0,buffer.length,null);if(!bytesRead)break;size+=bytesRead;if(size>before.size)fail('RELEASE_ARCHIVE_CHANGED');hash.update(buffer.subarray(0,bytesRead));}const after=await handle.stat(),current=await fs.lstat(file);if(size!==before.size||identity(after)!==identity(before)||identity(current)!==identity(before)||current.isSymbolicLink())fail('RELEASE_ARCHIVE_CHANGED');return hash.digest('hex');}finally{await handle.close();}
}

export async function buildFleetReleasePublication(input,{trust,keyId,privateKey,verifyProtectedUpgrade=null}={}){
 const pinned=publicationTrust(trust),plan=createPublicationPlan(input,{trust});
 const windowsRecovery=isWindowsRecoveryReleaseId(plan.releaseId);
 let protectedChanges=false;
 if(keyId!==pinned.keyId||privateKey?.asymmetricKeyType!=='ed25519'||!createPublicKey(privateKey).export({type:'spki',format:'der'}).equals(pinned.key.export({type:'spki',format:'der'})))fail('FLEET_PUBLICATION_SIGNER_MISMATCH');
 for(const artifact of plan.artifacts){
  const verified=await verifyExecutablePackage(artifact.runtimeRoot,{sourceCommit:plan.sourceCommit,platform:artifact.platform,arch:artifact.arch,nativePins:artifact.nativePins});
  const inventoryRecord=JSON.parse(await fs.readFile(path.join(artifact.runtimeRoot,'RELEASE.json'),'utf8'));
  if(inventoryRecord.sourceCommit!==plan.sourceCommit||sha256(JSON.stringify(inventoryRecord.files))!==verified.treeDigest)fail('FLEET_PUBLICATION_QUALIFICATION_DRIFT');
  const rows=new Map(inventoryRecord.files.map(row=>[row.path,row]));
  for(const file of [...(artifact.platform==='linux'?browserSupervisorFiles:supervisorFiles),...(artifact.platform==='win32'?['scripts/cloud-device.mjs','scripts/start-device.mjs']:[]),...(artifact.platform==='darwin'?['scripts/mac-repair-offline-fleet.mjs']:[]),...(windowsRecovery?windowsRecoveryFiles:[])])if(rows.get(file)?.kind!=='file'||!rows.get(file).size)fail('FLEET_SUPERVISOR_PACKAGE_INCOMPLETE');
  if(artifact.platform==='win32'){
   const targetFiles=protectedWindowsComponentPaths.map(name=>{const row=rows.get(name);return row?.kind==='file'&&hex(row.sha256)&&Number.isSafeInteger(row.size)&&row.size>0?{path:name,sha256:row.sha256,size:row.size}:null;});
   if(targetFiles.includes(null))fail('FLEET_PROTECTED_COMPONENT_TARGET_INVALID');
   const changes=artifact.componentBaseline.files.filter(old=>{const row=rows.get(old.path);return !row||row.kind!=='file'||row.sha256!==old.sha256||row.size!==old.size;});
   protectedChanges ||= changes.length>0;
   if(changes.length&&(windowsRecovery||!(typeof verifyProtectedUpgrade==='function'&&await verifyProtectedUpgrade({sourceCommit:plan.sourceCommit,platform:artifact.platform,arch:artifact.arch,treeDigest:verified.treeDigest,baseline:structuredClone(artifact.componentBaseline),changedPaths:changes.map(row=>row.path),targetFiles})===true)))fail('FLEET_PROTECTED_COMPONENT_UPDATE_REQUIRED');
  }
  if(verified.treeDigest!==artifact.qualification.treeDigest||await archiveHash(artifact.archivePath)!==artifact.qualification.archiveSha256)fail('FLEET_PUBLICATION_QUALIFICATION_DRIFT');
 }
 // The existing publisher independently binds each archive to its inventoried
 // tree. No signed bytes leave this function until every association succeeds.
 const built=await buildReleaseOffer(plan,{keyId,privateKey,windowsRecoveryQualified:windowsRecovery});
 return {...built,summary:{...built.summary,executableProfileVerified:true,localQualificationReceiptsBound:true,qualificationIsAttestation:false,allCompatibleDevicesAssignedByService:!plan.releaseId.startsWith('targeted-v1-'),audienceScope:plan.releaseId.startsWith('targeted-v1-')?'signed_device_ids':'compatible_fleet',approvedDeviceIds:[...plan.deviceIds],publicInstallersVerified:false,protectedComponentsUnchanged:!protectedChanges,protectedNativeUpgradeVerified:protectedChanges,protectedComponentBaselineDeviceIds:[...new Set(plan.artifacts.filter(a=>a.componentBaseline).map(a=>a.componentBaseline.deviceId))],fleetProtectedComponentCoverageVerified:false}};
}

async function readReceipt(file){
 let handle;
 try{
  const before=await fs.lstat(file);if(!before.isFile()||before.isSymbolicLink()||before.size>262144||!ownerModeMatches(before))fail('FLEET_PUBLICATION_RECEIPT_INVALID');
  handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));const opened=await handle.stat();if(opened.dev!==before.dev||opened.ino!==before.ino||opened.size!==before.size)fail('FLEET_PUBLICATION_RECEIPT_INVALID');
  const text=await handle.readFile('utf8'),after=await handle.stat();if(after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs)fail('FLEET_PUBLICATION_RECEIPT_INVALID');
  let record;try{record=JSON.parse(text);}catch{fail('FLEET_PUBLICATION_RECEIPT_INVALID');}const {checksum,...value}=record;
  if(checksum!==sha256(canonical(value))||record.schemaVersion!==1||!uuid(record.requestId)||!hex(record.digest)||!Number.isSafeInteger(record.attempts)||record.attempts<0||!['prepared','in_flight','outcome_unknown','published','rejected'].includes(record.phase))fail('FLEET_PUBLICATION_RECEIPT_INVALID');return value;
 }catch(error){if(error.code==='ENOENT')return null;throw error;}finally{await handle?.close();}
}
async function writeReceipt(file,value){
 const directory=path.dirname(file);await fs.mkdir(directory,{recursive:true,mode:0o700});let current=directory;
 for(;;){const stat=await fs.lstat(current);if(!stat.isDirectory()||stat.isSymbolicLink()||current===directory&&!ownerModeMatches(stat))fail('FLEET_PUBLICATION_RECEIPT_INVALID');const parent=path.dirname(current);if(parent===current)break;current=parent;}
 await atomicPrivateWrite(file,JSON.stringify({...value,checksum:sha256(canonical(value))})+'\n');await syncDirectory(directory);
}
async function verifyHostedArtifacts(accepted,fetchImpl){
 for(const artifact of accepted.manifest.artifacts){
  let response;try{response=await fetchImpl(artifact.url,{redirect:'error',signal:AbortSignal.timeout(120000)});}catch{fail('FLEET_HOSTED_ARTIFACT_UNAVAILABLE');}
  if(!response?.ok||!response.body?.getReader)fail('FLEET_HOSTED_ARTIFACT_UNAVAILABLE');
  const reader=response.body.getReader(),hash=createHash('sha256');let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>artifact.bytes)fail('FLEET_HOSTED_ARTIFACT_MISMATCH');hash.update(value);}}
  catch(error){if(error.code==='FLEET_HOSTED_ARTIFACT_MISMATCH')throw error;fail('FLEET_HOSTED_ARTIFACT_UNAVAILABLE');}
  finally{await reader.cancel().catch(()=>{});}
  if(size!==artifact.bytes||hash.digest('hex')!==artifact.sha256)fail('FLEET_HOSTED_ARTIFACT_MISMATCH');
 }
}

export async function publishApprovedRelease({connection,envelope,trust,receiptFile,request=hubRequest,fetchImpl=fetch}={}){
 const pinned=publicationTrust(trust);
 let hub;try{hub=new URL(connection?.url);}catch{fail('FLEET_PUBLICATION_HUB_MISMATCH');}
 if(hub.origin!==pinned.hubOrigin||hub.pathname!=='/'||hub.username||hub.password||hub.search||hub.hash||typeof connection.token!=='string'||connection.token.length<24||sha256(connection.token)!==pinned.accountId)fail('FLEET_PUBLICATION_HUB_MISMATCH');
 if(typeof receiptFile!=='string'||!path.isAbsolute(receiptFile))fail('FLEET_PUBLICATION_RECEIPT_INVALID');
 let saved=await readReceipt(receiptFile),payload;
 try{payload=JSON.parse(Buffer.from(envelope?.payload??'','base64'));}catch{fail('RELEASE_ENVELOPE_INVALID');}
 const context={...pinned,channel:payload.channel,deviceId:payload.deviceIds?.[0],platform:payload.artifacts?.[0]?.platform,arch:payload.artifacts?.[0]?.arch};
 const digest=sha256(Buffer.from(envelope?.payload??'','base64'));
 if(saved&&(saved.digest!==digest||saved.hubOrigin!==pinned.hubOrigin||saved.accountId!==pinned.accountId||saved.channel!==payload.channel||saved.sourceCommit!==payload.sourceCommit||saved.releaseId!==payload.releaseId||saved.sequence!==payload.sequence||canonical(saved.envelope)!==canonical(envelope)))fail('FLEET_PUBLICATION_RECEIPT_MISMATCH');
 const accepted=saved?verifyRetainedReleaseOffer(envelope,context,saved.digest):verifyReleaseOffer(envelope,context);
 if(saved?.phase==='published')return {published:true,reconciledFromReceipt:true,currentAssignmentVerified:false,...saved.result};
 if(!saved){saved={schemaVersion:1,requestId:randomUUID(),hubOrigin:pinned.hubOrigin,accountId:pinned.accountId,channel:accepted.manifest.channel,releaseId:accepted.manifest.releaseId,sourceCommit:accepted.manifest.sourceCommit,sequence:accepted.manifest.sequence,digest:accepted.digest,envelope:accepted.envelope,phase:'prepared',attempts:0};await writeReceipt(receiptFile,saved);}
 if(['in_flight','outcome_unknown'].includes(saved.phase)){
  try{const status=await request(connection,'/admin/releases/status?'+new URLSearchParams({channel:saved.channel}),{timeoutMs:15000});if(status?.template?.digest===saved.digest){saved={...saved,phase:'published',result:{published:true,digest:saved.digest,sequence:saved.sequence,currentSequence:status.template.sequence,reconciled:true}};await writeReceipt(receiptFile,saved);return {...saved.result,currentAssignmentVerified:true};}}catch{/* Keep the exact original envelope; a read failure does not authorize another release. */}
 }
 // Repeating this exact envelope is idempotent at the service. An expired
 // unconfirmed publication stays unknown; never manufacture a new sequence.
 if(accepted.manifest.expiresAt<=Date.now())fail('FLEET_PUBLICATION_EXPIRED_UNCONFIRMED');
 await verifyHostedArtifacts(accepted,fetchImpl);
 if(accepted.manifest.expiresAt<=Date.now())fail('FLEET_PUBLICATION_EXPIRED_UNCONFIRMED');
 saved={...saved,phase:'in_flight',attempts:saved.attempts+1};await writeReceipt(receiptFile,saved);
 try{
  const result=await request(connection,'/admin/releases/publish',{body:{envelope:saved.envelope,channel:saved.channel},timeoutMs:isWindowsRecoveryReleaseId(accepted.manifest.releaseId)?150000:30000});
  if(result?.published!==true||result.digest!==saved.digest||result.sequence!==saved.sequence||!Number.isSafeInteger(result.currentSequence)||result.currentSequence<saved.sequence)fail('FLEET_PUBLICATION_ACK_INVALID');
  saved={...saved,phase:'published',result:{published:true,digest:result.digest,sequence:result.sequence,currentSequence:result.currentSequence,idempotent:result.idempotent===true,hostedArtifactsVerified:true}};await writeReceipt(receiptFile,saved);return {...saved.result,currentAssignmentVerified:result.currentSequence===result.sequence};
 }catch(error){
  saved={...saved,phase:'outcome_unknown'};await writeReceipt(receiptFile,saved);throw Object.assign(updateError(/^[A-Z][A-Z0-9_]{0,95}$/.test(error?.code??'')?error.code:'FLEET_PUBLICATION_UNCONFIRMED'),{requestId:saved.requestId,releaseDigest:saved.digest,effectOutcome:'unknown',retrySafe:false,instruction:'Resume with the same envelope and receipt; do not increment the release sequence.'});
 }
}
