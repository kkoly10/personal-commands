import {createHash} from 'node:crypto';
import {createCloudProtectedReadbackReader,protectedWindowsComponentPaths,validateFreshProtectedReadback,validateProtectedReadbackConfig} from './release-protected-readback.mjs';
import {isWindowsRecoveryReleaseId,requireEnrolledAudience,validateWindowsRecoveryScope} from './fleet-releases.mjs';
import {windowsRecoveryFiles} from './windows-recovery-files.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex');
const canonical=value=>Array.isArray(value)?'['+value.map(canonical).join(',')+']':value&&typeof value==='object'?'{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}':JSON.stringify(value);
const fail=code=>{throw Object.assign(Error(code),{code});};
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/.test(value);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const source=value=>typeof value==='string'&&/^[a-f0-9]{40}$/.test(value);
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===keys.slice().sort().join(',');

function validatePlan(body,fleet,now){
 if(!exact(body,['schemaVersion','requestId','plan','protectedReadbackConfig'])||body.schemaVersion!==1||!uuid(body.requestId))fail('RELEASE_SIGN_PREPARE_INVALID');
 const p=body.plan;
 if(!exact(p,['releaseId','sourceCommit','sequence','channel','accountId','deviceIds','issuedAt','expiresAt','artifacts'])||
  !id(p.releaseId)||!source(p.sourceCommit)||!Number.isSafeInteger(p.sequence)||p.sequence<1||p.channel!=='owner-development'||p.accountId!==fleet.accountId||
  !Number.isSafeInteger(p.issuedAt)||!Number.isSafeInteger(p.expiresAt)||p.issuedAt<0||p.issuedAt>now+60000||
  p.expiresAt-now<900000||p.expiresAt-p.issuedAt>3600000)fail('RELEASE_SIGN_PLAN_INVALID');
 if(!Array.isArray(p.deviceIds)||!p.deviceIds.length||p.deviceIds.length>128||p.deviceIds.some(value=>!uuid(value))||new Set(p.deviceIds).size!==p.deviceIds.length)fail('RELEASE_SIGN_AUDIENCE_INVALID');
 const windowsRecovery=validateWindowsRecoveryScope(p);
 const macOnlyTargeted=p.releaseId.startsWith('targeted-v1-')&&p.artifacts?.length===1&&p.artifacts[0]?.platform==='darwin';
 if(!Array.isArray(p.artifacts)||p.artifacts.length>4||!macOnlyTargeted&&!windowsRecovery&&(!p.artifacts.some(a=>a.platform==='darwin')||!p.artifacts.some(a=>a.platform==='win32')||p.artifacts.length<2))fail('RELEASE_BOTH_PLATFORMS_REQUIRED');
 const targets=new Set();
 for(const a of p.artifacts){
  if(!exact(a,['platform','arch','format','url','bytes','sha256','treeDigest','qualification','componentBaseline'])||
   !['darwin','win32','linux'].includes(a.platform)||!['x64','arm64'].includes(a.arch)||a.platform==='linux'&&a.arch!=='x64'||a.format!=='tar.gz'||
   !Number.isSafeInteger(a.bytes)||a.bytes<1||a.bytes>512*1024*1024||!hex(a.sha256)||!hex(a.treeDigest)||typeof a.url!=='string'||a.url.length>2048)fail('RELEASE_SIGN_ARTIFACT_INVALID');
  const target=a.platform+'/'+a.arch;if(targets.has(target))fail('RELEASE_ARTIFACT_AMBIGUOUS');targets.add(target);
  let url;try{url=new URL(a.url);}catch{fail('RELEASE_ARTIFACT_ORIGIN_DENIED');}
  if(url.protocol!=='https:'||!fleet.artifactOrigins.includes(url.origin)||url.href!==a.url||url.username||url.password||url.search||url.hash||!url.pathname.endsWith('.tar.gz'))fail('RELEASE_ARTIFACT_ORIGIN_DENIED');
  const q=a.qualification;
  if(!exact(q,['schemaVersion','kind','sourceCommit','platform','arch','treeDigest','archiveSha256','result','checks'])||q.schemaVersion!==1||q.kind!=='local-fleet-release-qualification-v1'||q.sourceCommit!==p.sourceCommit||q.platform!==a.platform||q.arch!==a.arch||q.treeDigest!==a.treeDigest||q.archiveSha256!==a.sha256||q.result!=='passed'||!Number.isSafeInteger(q.checks)||q.checks<1)fail('RELEASE_SIGN_QUALIFICATION_INVALID');
  if(a.platform==='win32'){
   const b=a.componentBaseline;
   if(!exact(b,['schemaVersion','kind','deviceId','sourceCommit','files'])||b.schemaVersion!==1||b.kind!=='installed-protected-components-v1'||!uuid(b.deviceId)||!p.deviceIds.includes(b.deviceId)||!source(b.sourceCommit)||!Array.isArray(b.files)||b.files.length!==protectedWindowsComponentPaths.length||new Set(b.files.map(row=>row.path)).size!==protectedWindowsComponentPaths.length||b.files.some(row=>!exact(row,['path','sha256','size'])||!protectedWindowsComponentPaths.includes(row.path)||!hex(row.sha256)||!Number.isSafeInteger(row.size)||row.size<1))fail('RELEASE_SIGN_PROTECTED_BASELINE_INVALID');
  }else if(a.componentBaseline!==null)fail('RELEASE_SIGN_PROTECTED_BASELINE_INVALID');
 }
 const windows=p.artifacts.filter(a=>a.platform==='win32');
 if(macOnlyTargeted){
  if(body.protectedReadbackConfig!==null)fail('WINDOWS_PROTECTED_READBACK_CONFIG_INVALID');
  return {plan:structuredClone(p),config:null,macOnlyTargeted:true,windowsRecovery:false};
 }
 const config=validateProtectedReadbackConfig(body.protectedReadbackConfig);
 if(windows.length!==1||windows[0].arch!=='x64'||windows[0].componentBaseline.deviceId!==config.deviceId||!p.deviceIds.includes(config.deviceId))fail('WINDOWS_PROTECTED_READBACK_CONFIG_INVALID');
 return {plan:structuredClone(p),config,macOnlyTargeted:false,windowsRecovery};
}

function verifiedFiles(result){
 if(!result||result.executableProfileVerified!==true||result.platformMetadataVerified!==true||!Array.isArray(result.files)||!result.files.length||result.files.length>50000)fail('RELEASE_HOSTED_PROFILE_UNVERIFIED');
 const files=new Map();
 for(const row of result.files){
  if(!exact(row,['path','kind','sha256','size'])||typeof row.path!=='string'||row.kind!=='file'||!hex(row.sha256)||!Number.isSafeInteger(row.size)||row.size<0||files.has(row.path))fail('RELEASE_HOSTED_PROFILE_UNVERIFIED');
  files.set(row.path,row);
 }
 return files;
}

const nativeRows=files=>[...files.values()].filter(row=>row.path.startsWith('bin/')||row.path.startsWith('native/')||row.path==='runtime/node').map(row=>({path:row.path,sha256:row.sha256,size:row.size})).sort((a,b)=>a.path.localeCompare(b.path));
// Reviewed one-time Mac PTY addition. The metadata file's exact bytes bind
// the listed C source and arm64 binary hashes. This grants no general native
// delta: existing native rows must still match the signed prior artifact.
const reviewedMacPtyAddition=Object.freeze([
 {path:'bin/pc-pty-relay',sha256:'b7602254591c17ef1691a05ecbe50e291026401cf1c1f1873d3e8a23f4738fab',size:52496},
 {path:'bin/pty-build.json',sha256:'d5f0eb5c9129e90edf92a36835aadd010469eb8fe715eecc78a9bd7b489a4dbb',size:165},
 {path:'native/macos/PtyRelay.c',sha256:'5bdefdbc16c03bcaf60bc3f150425d52b3006d1b399fb767302ebb6cfea8aa36',size:5446}
]);

function sameMacNativeRows(prior,candidate){
 const oldRows=nativeRows(prior),newRows=nativeRows(candidate);
 if(canonical(oldRows)===canonical(newRows))return true;
 const oldPaths=new Set(oldRows.map(row=>row.path)),newMap=new Map(newRows.map(row=>[row.path,row]));
 if(reviewedMacPtyAddition.some(row=>oldPaths.has(row.path)||canonical(newMap.get(row.path))!==canonical(row)))return false;
 const additions=new Set(reviewedMacPtyAddition.map(row=>row.path));
 return canonical(oldRows)===canonical(newRows.filter(row=>!additions.has(row.path)));
}

async function loadMacNativeBaseline({fleet,plan,verifyHostedArtifact,macOnlyTargeted,windowsRecovery}){
 // The owner Bearer authenticates the request, but does not grant authority
 // to introduce a new native Mac binary. Compare against a previously signed
 // channel head whose hosted archive is independently verified again.
 const current=await fleet.rpc('status',{channel:plan.channel}),template=current?.template;
 if(macOnlyTargeted||windowsRecovery)requireEnrolledAudience(current?.devices,plan.deviceIds,windowsRecovery?'win32':'darwin');
 if(!template?.envelope||!hex(template.digest))fail('RELEASE_MAC_NATIVE_BASELINE_UNAVAILABLE');
 const prior=fleet.verify(template.envelope,plan.channel,true);
 if(prior.digest!==template.digest||canonical(prior.manifest)!==canonical(template.manifest)||plan.sequence!==prior.manifest.sequence+1)fail('RELEASE_MAC_NATIVE_BASELINE_UNAVAILABLE');
 // If preparation is abandoned, its SQL reservation ends at candidate expiry.
 // The old signed head must remain valid long enough for the next offer/status
 // to renew it after that boundary. Near-expiry heads are renewed by the
 // existing owner status route before a new plan is created.
 if(prior.manifest.expiresAt-plan.expiresAt<3600000)fail('RELEASE_PRIOR_HEAD_TOO_CLOSE');
 const priorFiles=new Map();
 await Promise.all(plan.artifacts.filter(a=>a.platform==='darwin').map(async artifact=>{
  let baseline=prior;
  if(isWindowsRecoveryReleaseId(prior.manifest.releaseId)){
   const historical=(await fleet.macNativeBaseline(plan.channel,artifact.arch,prior.digest))?.template;
   if(!historical?.envelope||!hex(historical.digest))fail('RELEASE_MAC_NATIVE_BASELINE_UNAVAILABLE');
   baseline=fleet.verify(historical.envelope,plan.channel,true);
   if(baseline.digest!==historical.digest||canonical(baseline.manifest)!==canonical(historical.manifest)||baseline.manifest.sequence>=prior.manifest.sequence)fail('RELEASE_MAC_NATIVE_BASELINE_UNAVAILABLE');
  }
  const old=baseline.manifest.artifacts.find(a=>a.platform==='darwin'&&a.arch===artifact.arch);
  if(!old||old.format!=='tar.gz')fail('RELEASE_MAC_NATIVE_BASELINE_UNAVAILABLE');
  // A signed offer includes its entrypoint; the hosted byte verifier accepts
  // only the seven artifact identity fields. Keep that input shape exact.
  const {platform,arch,format,url,bytes,sha256,treeDigest}=old;
  const result=await verifyHostedArtifact({platform,arch,format,url,bytes,sha256,treeDigest},{sourceCommit:baseline.manifest.sourceCommit});
  if(result?.bytes!==old.bytes||result?.sha256!==old.sha256||result?.treeDigest!==old.treeDigest)fail('RELEASE_MAC_NATIVE_BASELINE_CHANGED');
  priorFiles.set(artifact.arch,verifiedFiles(result));
 }));
 return {digest:prior.digest,files:priorFiles};
}

// This function never reads, returns or logs the signing key. All expensive
// proofs precede FleetReleases.sign. A missing verifier fails before signing.
export async function prepareCloudFleetRelease(body,{fleet,store,ownerToken,verifyHostedArtifact,now=Date.now}={}){
 if(!fleet||typeof fleet.sign!=='function'||typeof fleet.verify!=='function'||!store||typeof store.releaseSignRpc!=='function'||typeof ownerToken!=='string'||ownerToken.length<24||hash(ownerToken)!==fleet.accountId||typeof verifyHostedArtifact!=='function')fail('RELEASE_SIGN_SERVICE_UNAVAILABLE');
 const {plan,config,macOnlyTargeted,windowsRecovery}=validatePlan(body,fleet,now());
 const fingerprint=hash(canonical(body));
 // A lost response can recover the exact previously issued envelope without
 // touching the device or re-signing a new sequence.
 const existing=await store.releaseSignRpc('read',{accountId:fleet.accountId,channel:plan.channel,requestId:body.requestId,fingerprint});
 if(existing?.prepared===true){
  const accepted=fleet.verify(existing.envelope,plan.channel,true);
  if(accepted.digest!==existing.digest||canonical(accepted.manifest)!==canonical(existing.manifest))fail('RELEASE_SIGN_RECEIPT_CORRUPT');
  return {prepared:true,idempotent:true,digest:accepted.digest,envelope:existing.envelope,summary:existing.summary};
 }
 if(existing?.prepared!==false)fail('RELEASE_SIGN_RECEIPT_INVALID');
 // Run the two bounded hosted-verification phases concurrently. The native
 // readback begins only after both complete; this fits the 300 s function cap.
 const [hosted,macBaseline]=await Promise.all([
  Promise.all(plan.artifacts.map(input=>verifyHostedArtifact({platform:input.platform,arch:input.arch,format:input.format,url:input.url,bytes:input.bytes,sha256:input.sha256,treeDigest:input.treeDigest},{sourceCommit:plan.sourceCommit,requireWindowsColdCoordinator:input.platform==='win32',...(windowsRecovery&&{requireWindowsRecoveryCoordinator:true})}))),
  loadMacNativeBaseline({fleet,plan,verifyHostedArtifact,macOnlyTargeted,windowsRecovery})
 ]);
 const artifacts=[];let windowsFiles=null;const macFiles=new Map();
 for(let index=0;index<plan.artifacts.length;index++){
  const input=plan.artifacts[index],result=hosted[index];
  if(!result||result.bytes!==input.bytes||result.sha256!==input.sha256||result.treeDigest!==input.treeDigest)fail('RELEASE_HOSTED_ARTIFACT_MISMATCH');
  const files=verifiedFiles(result);
  if(input.platform==='win32'){
   const required=windowsRecovery?windowsRecoveryFiles:['scripts/coordinate-windows-cold-recovery.ps1'];
   if(required.some(file=>!files.get(file)?.size))fail('RELEASE_HOSTED_COORDINATOR_MISSING');
   windowsFiles=files;
  }
  if(input.platform==='darwin')macFiles.set(input.arch,files);
  artifacts.push({platform:input.platform,arch:input.arch,format:input.format,url:input.url,bytes:result.bytes,sha256:result.sha256,treeDigest:result.treeDigest,entrypoint:'src/devices/runtime-child.mjs'});
 }
 for(const [arch,priorFiles] of macBaseline.files){if(!macFiles.has(arch)||!sameMacNativeRows(priorFiles,macFiles.get(arch)))fail('RELEASE_MAC_NATIVE_CONTINUITY_REQUIRED');}
 const previousReleaseDigest=macBaseline.digest;
 let protectedSummary={protectedDeviceId:null,protectedManifestSha256:null,protectedJournalState:'not_applicable'};
 if(config){
  if(!windowsFiles||windowsFiles.get('scripts/read-windows-protected-upgrade.ps1')?.sha256!==config.scriptSha256)fail('WINDOWS_PROTECTED_READBACK_SCRIPT_MISMATCH');
  const targetFiles=protectedWindowsComponentPaths.map(name=>{const row=windowsFiles.get(name);return row&&row.size>0?{path:name,sha256:row.sha256,size:row.size}:null;});
  if(targetFiles.includes(null))fail('FLEET_PROTECTED_COMPONENT_TARGET_INVALID');
  const windows=plan.artifacts.find(a=>a.platform==='win32');
  if(windowsRecovery&&windows.componentBaseline.files.some(row=>{const target=windowsFiles.get(row.path);return row.sha256!==target.sha256||row.size!==target.size;}))fail('FLEET_PROTECTED_COMPONENT_UPDATE_REQUIRED');
  const reader=createCloudProtectedReadbackReader({config,store,principal:fleet.accountId,now});
  const queryStartedAt=now();
  let installed;try{installed=await reader({deviceId:config.deviceId});}catch{fail('FLEET_PROTECTED_COMPONENT_UPDATE_REQUIRED');}
  if(!validateFreshProtectedReadback({installed,queryStartedAt,deviceId:config.deviceId,baseline:windows.componentBaseline,targetFiles,now:now()}))fail('FLEET_PROTECTED_COMPONENT_UPDATE_REQUIRED');
  protectedSummary={protectedDeviceId:config.deviceId,protectedManifestSha256:installed.manifest.sha256,protectedJournalState:'committed'};
 }
 const manifest={schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:plan.releaseId,sourceCommit:plan.sourceCommit,sequence:plan.sequence,channel:plan.channel,accountId:fleet.accountId,deviceIds:plan.deviceIds,issuedAt:plan.issuedAt,expiresAt:plan.expiresAt,protocolVersion:1,stateVersion:1,artifacts};
 if(manifest.expiresAt-now()<900000)fail('RELEASE_EXPIRED');
 const envelope=fleet.sign(manifest),approved=fleet.verify(envelope,plan.channel);
 const summary={sourceCommit:plan.sourceCommit,sequence:plan.sequence,channel:plan.channel,releaseId:plan.releaseId,previousReleaseDigest,verifiedArtifactSha256:artifacts.map(a=>a.sha256),macNativeContinuityVerified:macBaseline.files.size>0,...protectedSummary,qualificationIsAttestation:false};
 const saved=await store.releaseSignRpc('prepare',{accountId:fleet.accountId,channel:plan.channel,requestId:body.requestId,fingerprint,manifest,envelope,digest:approved.digest,summary});
 if(saved?.prepared!==true)fail('RELEASE_SIGN_RECEIPT_INVALID');
 const retained=fleet.verify(saved.envelope,plan.channel,true);
 if(retained.digest!==saved.digest||canonical(retained.manifest)!==canonical(saved.manifest))fail('RELEASE_SIGN_RECEIPT_CORRUPT');
 return {prepared:true,idempotent:saved.idempotent===true,digest:retained.digest,envelope:saved.envelope,summary:saved.summary};
}
