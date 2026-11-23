import {createHash,createPrivateKey,createPublicKey,sign,verify} from 'node:crypto';

const canonical=value=>Array.isArray(value)?'['+value.map(canonical).join(',')+']':value&&typeof value==='object'?'{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}':JSON.stringify(value);
const hash=value=>createHash('sha256').update(value).digest('hex');
const fail=code=>{throw Object.assign(Error(code),{code});};
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/.test(value);
// Protocol v1 has no audience-mode field. This signed releaseId namespace
// opts into a listed-device rollout without changing older shared releases.
const listedAudience=manifest=>manifest.releaseId.startsWith('targeted-v1-');
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===keys.slice().sort().join(',');
export const isWindowsRecoveryReleaseId=value=>typeof value==='string'&&value.startsWith('targeted-v1-windows-recovery-');
export function validateWindowsRecoveryScope({releaseId,channel,deviceIds,artifacts}){
 if(!isWindowsRecoveryReleaseId(releaseId))return false;
 if(releaseId==='targeted-v1-windows-recovery-'||channel!=='owner-development'||!Array.isArray(deviceIds)||deviceIds.length!==1||!uuid(deviceIds[0])||
  !Array.isArray(artifacts)||artifacts.length!==1||artifacts[0]?.platform!=='win32'||artifacts[0].arch!=='x64'||artifacts[0].format!=='tar.gz')fail('RELEASE_WINDOWS_RECOVERY_SCOPE_INVALID');
 return true;
}
export function requireEnrolledAudience(devices,deviceIds,platform){
 if(!Array.isArray(devices))fail('RELEASE_SIGN_AUDIENCE_INVALID');
 for(const deviceId of deviceIds){
  const matches=devices.filter(device=>device?.deviceId===deviceId);
  if(matches.length!==1||matches[0].platform!==platform)fail('RELEASE_SIGN_AUDIENCE_INVALID');
 }
}
function base64(value,max){if(typeof value!=='string'||value.length>max||value.length%4||!/^[A-Za-z0-9+/]*={0,2}$/.test(value))fail('RELEASE_ENVELOPE_INVALID');const result=Buffer.from(value,'base64');if(result.toString('base64')!==value)fail('RELEASE_ENVELOPE_INVALID');return result;}

// Cloud verification intentionally has no filesystem/package dependency. Its
// signed wire contract is checked against the endpoint verifier in tests.
export function verifyFleetEnvelope(envelope,{keys,accountId,channel,artifactOrigins,now=Date.now(),allowExpired=false}){
 if(!exact(envelope,['keyId','payload','signature'])||!id(envelope.keyId))fail('RELEASE_ENVELOPE_INVALID');
 const key=keys.get(envelope.keyId);if(key?.asymmetricKeyType!=='ed25519')fail('RELEASE_SIGNER_UNTRUSTED');
 const bytes=base64(envelope.payload,88000),signature=base64(envelope.signature,88);
 if(bytes.length>65536||signature.length!==64||!verify(null,bytes,key,signature))fail('RELEASE_SIGNATURE_INVALID');
 let manifest;try{const text=bytes.toString('utf8');manifest=JSON.parse(text);if(!Buffer.from(text).equals(bytes)||canonical(manifest)!==text)fail('RELEASE_METADATA_INVALID');}catch{fail('RELEASE_METADATA_INVALID');}
 if(!exact(manifest,['schemaVersion','kind','releaseId','sourceCommit','sequence','channel','accountId','deviceIds','issuedAt','expiresAt','protocolVersion','stateVersion','artifacts'])||manifest.schemaVersion!==1||manifest.kind!=='personal-commands-runtime-v1'||!id(manifest.releaseId)||typeof manifest.sourceCommit!=='string'||!/^[a-f0-9]{40}$/.test(manifest.sourceCommit)||!Number.isSafeInteger(manifest.sequence)||manifest.sequence<1)fail('RELEASE_METADATA_INVALID');
 if(!id(channel)||manifest.channel!==channel)fail('RELEASE_CHANNEL_MISMATCH');
 if(!hex(accountId)||manifest.accountId!==accountId)fail('RELEASE_ACCOUNT_MISMATCH');
 if(!Array.isArray(manifest.deviceIds)||!manifest.deviceIds.length||manifest.deviceIds.length>128||!manifest.deviceIds.every(id)||new Set(manifest.deviceIds).size!==manifest.deviceIds.length)fail('RELEASE_DEVICE_MISMATCH');
 if(!Number.isSafeInteger(now)||!Number.isSafeInteger(manifest.issuedAt)||!Number.isSafeInteger(manifest.expiresAt)||manifest.issuedAt<0||manifest.expiresAt<=manifest.issuedAt||manifest.expiresAt-manifest.issuedAt>604800000||!allowExpired&&(manifest.issuedAt>now+60000||manifest.expiresAt<=now))fail('RELEASE_EXPIRED');
 if(manifest.protocolVersion!==1||manifest.stateVersion!==1)fail('RELEASE_COMPATIBILITY_BLOCKED');
 if(!Array.isArray(artifactOrigins)||!artifactOrigins.length||artifactOrigins.some(origin=>{try{const url=new URL(origin);return url.protocol!=='https:'||url.origin!==origin;}catch{return true;}}))fail('RELEASE_TRUST_CONFIG_INVALID');
 if(!Array.isArray(manifest.artifacts)||!manifest.artifacts.length||manifest.artifacts.length>4)fail('RELEASE_METADATA_INVALID');
 validateWindowsRecoveryScope(manifest);
 const targets=new Set();for(const artifact of manifest.artifacts){
  if(!exact(artifact,['platform','arch','format','url','bytes','sha256','treeDigest','entrypoint'])||!['darwin','win32','linux'].includes(artifact.platform)||!['x64','arm64'].includes(artifact.arch)||artifact.platform==='linux'&&artifact.arch!=='x64'||!['tar.gz','zip'].includes(artifact.format)||!hex(artifact.sha256)||!hex(artifact.treeDigest)||!Number.isSafeInteger(artifact.bytes)||artifact.bytes<1||artifact.bytes>512*1024*1024||artifact.entrypoint!=='src/devices/runtime-child.mjs'||typeof artifact.url!=='string'||artifact.url.length>2048)fail('RELEASE_ARTIFACT_INVALID');
  let url;try{url=new URL(artifact.url);}catch{fail('RELEASE_ARTIFACT_INVALID');}
  if(url.protocol!=='https:'||!artifactOrigins.includes(url.origin)||url.href!==artifact.url||url.username||url.password||url.search||url.hash||!url.pathname.endsWith('.'+artifact.format))fail('RELEASE_ARTIFACT_ORIGIN_DENIED');
  const target=artifact.platform+'/'+artifact.arch;if(targets.has(target))fail('RELEASE_ARTIFACT_AMBIGUOUS');targets.add(target);
 }
 return {manifest,digest:hash(bytes),envelope:{...envelope}};
}

export function releaseConfigFromEnv(env=process.env){
 try{
  const publicKeys=JSON.parse(env.PC_RELEASE_PUBLIC_KEYS??'{}');if(!publicKeys||Array.isArray(publicKeys)||typeof publicKeys!=='object')fail('RELEASE_TRUST_CONFIG_INVALID');
  const keys=new Map(Object.entries(publicKeys).map(([keyId,pem])=>{if(!id(keyId)||typeof pem!=='string')fail('RELEASE_TRUST_CONFIG_INVALID');const key=createPublicKey(pem);if(key.asymmetricKeyType!=='ed25519')fail('RELEASE_TRUST_CONFIG_INVALID');return [keyId,key];}));
  const artifactOrigins=JSON.parse(env.PC_RELEASE_ARTIFACT_ORIGINS??'[]');
  let signer=null;if(env.PC_RELEASE_SIGNING_KEY){const privateKey=createPrivateKey(env.PC_RELEASE_SIGNING_KEY),keyId=env.PC_RELEASE_SIGNING_KEY_ID,pinned=keys.get(keyId);if(privateKey.asymmetricKeyType!=='ed25519'||!pinned||!createPublicKey(privateKey).export({type:'spki',format:'der'}).equals(pinned.export({type:'spki',format:'der'})))fail('RELEASE_SIGNER_CONFIG_INVALID');signer={keyId,privateKey};}
  return {keys,artifactOrigins,signer};
 }catch(error){if(typeof error.code==='string'&&error.code.startsWith('RELEASE_'))throw error;fail('RELEASE_TRUST_CONFIG_INVALID');}
}

export class FleetReleases {
 constructor({store,accountId,keys,artifactOrigins,signer=null,now=()=>Date.now(),verifyHostedArtifact=null}){if(!hex(accountId))fail('RELEASE_ACCOUNT_MISMATCH');Object.assign(this,{store,accountId,keys,artifactOrigins,signer,now,verifyHostedArtifact});}
 verify(envelope,channel,allowExpired=false){return verifyFleetEnvelope(envelope,{keys:this.keys,accountId:this.accountId,channel,artifactOrigins:this.artifactOrigins,now:this.now(),allowExpired});}
 rpc(action,body){return this.store.releaseRpc(action,{...body,accountId:this.accountId});}
 async macNativeBaseline(channel,arch,expectedHeadDigest){
  if(channel!=='owner-development'||!['x64','arm64'].includes(arch)||!hex(expectedHeadDigest))fail('RELEASE_MAC_NATIVE_BASELINE_UNAVAILABLE');
  return this.store.releasePlatformBaselineRpc({channel,arch,expectedHeadDigest,accountId:this.accountId});
 }
 sign(manifest){if(!this.signer)fail('RELEASE_SIGNER_NOT_CONFIGURED');const bytes=Buffer.from(canonical(manifest));return {keyId:this.signer.keyId,payload:bytes.toString('base64'),signature:sign(null,bytes,this.signer.privateKey).toString('base64')};}
 async publish(body){
  if(!exact(body,['envelope','channel']))fail('RELEASE_PUBLICATION_INVALID');
  const approved=this.verify(body.envelope,body.channel);
  if(isWindowsRecoveryReleaseId(approved.manifest.releaseId)){
   const current=await this.rpc('status',{channel:body.channel});
   // The status RPC lists enrolled, non-revoked devices, including offline
   // ones. A previously confirmed identical head remains safe to reconcile.
   if(current?.template?.digest!==approved.digest){
    requireEnrolledAudience(current?.devices,approved.manifest.deviceIds,'win32');
    // The offline publishing path may have an owner-signed envelope prepared
    // locally. Independently verify its hosted v2 archive before assignment.
    const {platform,arch,format,url,bytes,sha256,treeDigest}=approved.manifest.artifacts[0];
    const verifyHosted=this.verifyHostedArtifact??(await import('./hosted-release-verifier.mjs')).verifyHostedReleaseArtifact;
    await verifyHosted({platform,arch,format,url,bytes,sha256,treeDigest},{sourceCommit:approved.manifest.sourceCommit,requireWindowsRecoveryCoordinator:true});
    this.verify(approved.envelope,body.channel);
    const confirmed=await this.rpc('status',{channel:body.channel});
    if(confirmed?.template?.digest!==approved.digest)requireEnrolledAudience(confirmed?.devices,approved.manifest.deviceIds,'win32');
   }
  }
  return this.rpc('publish',{channel:body.channel,...approved});
 }
 async current(channel,device){
  if(!id(channel))fail('RELEASE_CHANNEL_MISMATCH');
  let current=await this.rpc(device?'current':'status',{channel,...device}),renewalDeferred=false;
  const template=current.template;if(!template)return current;
  const accepted=this.verify(template.envelope,channel,true);
  if(accepted.digest!==template.digest)fail('RELEASE_STORAGE_CORRUPT');
  // Renewal is a new signed sequence of the same approved immutable release.
  // A database CAS serializes concurrent feed/status requests. Existing exact
  // device offers are never rewritten at their previous sequence.
  if(this.signer&&accepted.manifest.expiresAt-this.now()<86400000){
   if(accepted.manifest.sequence>=Number.MAX_SAFE_INTEGER)fail('RELEASE_SEQUENCE_EXHAUSTED');
   const issuedAt=this.now(),manifest={...accepted.manifest,sequence:accepted.manifest.sequence+1,issuedAt,expiresAt:issuedAt+604800000};
   const renewed=this.verify(this.sign(manifest),channel);
   try{await this.rpc('renew',{channel,expectedDigest:accepted.digest,...renewed});}
   catch(error){if(error?.code!=='RELEASE_SIGN_SEQUENCE_RESERVED')throw error;renewalDeferred=true;}
   current=await this.rpc(device?'current':'status',{channel,...device});
  }
  return renewalDeferred?{...current,renewalDeferred:true}:current;
 }
 // A cold existing-device adoption cannot present the live device session.
 // Read the current approved head and active account membership only; unlike
 // current()/offer(), this path must neither renew nor persist an offer.
 async exactDeviceOffer({channel,deviceId,arch}={}){
  if(!id(channel)||!uuid(deviceId)||!['x64','arm64'].includes(arch))fail('RELEASE_EXACT_DEVICE_INPUT_INVALID');
  if(!this.signer)fail('RELEASE_SIGNER_NOT_CONFIGURED');
  const current=await this.rpc('status',{channel}),template=current?.template;
  if(!template)fail('RELEASE_CURRENT_HEAD_REQUIRED');
  const approved=this.verify(template.envelope,channel),manifest=approved.manifest;
  if(approved.digest!==template.digest||canonical(manifest)!==canonical(template.manifest))fail('RELEASE_STORAGE_CORRUPT');
  if(!listedAudience(manifest))fail('RELEASE_EXACT_DEVICE_TARGET_REQUIRED');
  if(!manifest.deviceIds.includes(deviceId))fail('RELEASE_AUDIENCE_DENIED');
  if(!Array.isArray(current.devices))fail('RELEASE_STORAGE_CORRUPT');
  const members=current.devices.filter(device=>device?.deviceId===deviceId);
  if(members.length!==1)fail(members.length?'RELEASE_STORAGE_CORRUPT':'RELEASE_DEVICE_NOT_ELIGIBLE');
  const platform=members[0].platform;
  if(!['darwin','win32','linux'].includes(platform)||!manifest.artifacts.some(artifact=>artifact.platform===platform&&artifact.arch===arch))fail('RELEASE_PLATFORM_UNSUPPORTED');
  const derived=this.verify(this.sign({...manifest,deviceIds:[deviceId]}),channel);
  if(derived.manifest.deviceIds.length!==1||derived.manifest.deviceIds[0]!==deviceId||canonical({...derived.manifest,deviceIds:manifest.deviceIds})!==canonical(manifest))fail('RELEASE_STORAGE_CORRUPT');
  return {prepared:true,deviceId,platform,arch,releaseId:manifest.releaseId,sourceCommit:manifest.sourceCommit,sequence:manifest.sequence,expiresAt:manifest.expiresAt,headDigest:approved.digest,digest:derived.digest,envelope:derived.envelope};
 }
 async offer(deviceId,token,query){
  if(!uuid(deviceId)||typeof token!=='string'||token.length<16||!exact(query,['session','channel','arch','protocolVersion','stateVersion'])||typeof query.session!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(query.session)||!['x64','arm64'].includes(query.arch))fail('RELEASE_DEVICE_INPUT_INVALID');
  const device={deviceId,tokenHash:hash(token),session:query.session};
  const current=await this.current(query.channel,device),template=current.template;
  if(!template)return {assigned:false,digest:null,reason:'NO_RELEASE'};
  const accepted=this.verify(template.envelope,query.channel,true),manifest=accepted.manifest;
  const base={releaseId:manifest.releaseId,sourceCommit:manifest.sourceCommit,sequence:manifest.sequence,digest:current.offer?.digest??null};
  if(query.protocolVersion!==1||query.stateVersion!==1)return {assigned:false,...base,reason:'RELEASE_COMPATIBILITY_BLOCKED'};
  if(!manifest.artifacts.some(a=>a.platform===current.platform&&a.arch===query.arch))return {assigned:false,...base,reason:'RELEASE_PLATFORM_UNSUPPORTED'};
  if(manifest.expiresAt<=this.now())return {assigned:false,...base,reason:'RELEASE_EXPIRED'};
  // A targeted-v1 release binds its exact audience in the signed payload.
  // Older shared releases retain their existing compatible-fleet semantics.
  if(listedAudience(manifest)&&!manifest.deviceIds.includes(deviceId))return {assigned:false,...base,reason:'RELEASE_AUDIENCE_PENDING'};
  let offer=current.offer;
  if(!offer){
   let envelope;if(this.signer)envelope=this.sign({...manifest,deviceIds:[deviceId]});
   else if(manifest.deviceIds.includes(deviceId)&&(!listedAudience(manifest)||manifest.deviceIds.length===1))envelope=accepted.envelope;
   else if(listedAudience(manifest))return {assigned:false,...base,reason:'RELEASE_SIGNER_NOT_CONFIGURED'};
   else return {assigned:false,...base,reason:'RELEASE_AUDIENCE_PENDING'};
   const candidate=this.verify(envelope,query.channel);
   offer=await this.rpc('offer',{...device,channel:query.channel,templateDigest:accepted.digest,...candidate});
  }
  const verified=this.verify(offer.envelope,query.channel);
  if(verified.digest!==offer.digest||verified.manifest.sequence!==manifest.sequence||verified.manifest.sourceCommit!==manifest.sourceCommit||!verified.manifest.deviceIds.includes(deviceId)||listedAudience(manifest)&&(verified.manifest.deviceIds.length!==1||verified.manifest.deviceIds[0]!==deviceId))fail('RELEASE_STORAGE_CORRUPT');
  return {assigned:true,...base,digest:verified.digest,envelope:verified.envelope};
 }
 async report(deviceId,token,body){
  const fields=['session','channel','reportId','counter','desiredDigest','phase','actualSourceCommit','actualReleaseDigest','reasonCode'],supervisorFields=['supervisorSourceCommit','supervisorReleaseDigest','supervisorTreeDigest'];
  const withSupervisor=exact(body,[...fields,...supervisorFields]);
  if(!uuid(deviceId)||typeof token!=='string'||!(exact(body,fields)||withSupervisor)||!id(body.channel)||typeof body.session!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(body.session)||!uuid(body.reportId)||!Number.isSafeInteger(body.counter)||body.counter<1||!(body.desiredDigest===null||hex(body.desiredDigest))||!['pending','staging','staged','deferred_busy','activating','active','failed','blocked'].includes(body.phase)||!(body.actualSourceCommit===null||typeof body.actualSourceCommit==='string'&&/^[a-f0-9]{40}$/.test(body.actualSourceCommit))||!(body.actualReleaseDigest===null||hex(body.actualReleaseDigest))||!(body.reasonCode===null||typeof body.reasonCode==='string'&&/^[A-Z][A-Z0-9_]{1,79}$/.test(body.reasonCode))||withSupervisor&&(!(body.supervisorSourceCommit===null||typeof body.supervisorSourceCommit==='string'&&/^[a-f0-9]{40}$/.test(body.supervisorSourceCommit))||!supervisorFields.slice(1).every(field=>body[field]===null||hex(body[field]))))fail('RELEASE_REPORT_INVALID');
  return this.rpc('report',{deviceId,tokenHash:hash(token),...body,fingerprint:hash(canonical(body))});
 }
 async status(channel){const current=await this.current(channel);const template=current.template,platforms=new Set(template?.manifest.artifacts.map(a=>a.platform)??[]),audience=new Set(template?.manifest.deviceIds??[]),targeted=template?listedAudience(template.manifest):false;return {...current,devices:current.devices?.map(device=>{
  const excluded=targeted&&!audience.has(device.deviceId);
  return {...device,...(excluded?{desiredReleaseId:null,desiredSourceCommit:null,desiredSequence:null}:{}),compatibility:excluded?'RELEASE_AUDIENCE_PENDING':!platforms.has(device.platform)?'RELEASE_PLATFORM_UNSUPPORTED':device.desiredDigest?'compatible':'device_arch_not_yet_observed'};
 }),template:template?{releaseId:template.manifest.releaseId,sourceCommit:template.manifest.sourceCommit,sequence:template.manifest.sequence,digest:template.digest,expiresAt:template.manifest.expiresAt}:null,automaticRenewal:!!this.signer,deviceReports:'observations_not_attestations'};}
}
