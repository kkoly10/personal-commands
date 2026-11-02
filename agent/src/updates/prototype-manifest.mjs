// Development prototype only. Not registered as an MCP tool or installed updater.
import {createHash,verify} from 'node:crypto';
export const UPDATE_CHANNEL='owner-development-prototype';
export const PROTOTYPE_MARKER='PERSONAL_COMMANDS_UPDATE_PROTOTYPE_V1';
export const sha256=value=>createHash('sha256').update(value).digest('hex');
export function updateError(code){return Object.assign(new Error(code),{code});}
const fail=code=>{throw updateError(code);};
const exact=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===keys.slice().sort().join(',');
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/.test(x);
export function canonical(value){
 if(value===null||typeof value==='boolean'||typeof value==='string')return JSON.stringify(value);
 if(typeof value==='number'&&Number.isFinite(value))return JSON.stringify(value);
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 if(value&&Object.getPrototypeOf(value)===Object.prototype)return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
 fail('UPDATE_METADATA_INVALID');
}
export function verifyOffer(envelope,{keys,accountId,deviceId,platform,arch,origin,now=Date.now(),allowExpiredInstalled=false}){
 if(!exact(envelope,['keyId','payload','signature'])||!id(envelope.keyId)||typeof envelope.payload!=='string'||envelope.payload.length>88000||typeof envelope.signature!=='string')fail('UPDATE_ENVELOPE_INVALID');
 const key=keys.get(envelope.keyId);if(!key||key.asymmetricKeyType!=='ed25519')fail('UPDATE_SIGNER_UNTRUSTED');
 const decode=text=>{if(!/^[A-Za-z0-9+/]*={0,2}$/.test(text)||text.length%4!==0)fail('UPDATE_ENVELOPE_INVALID');const b=Buffer.from(text,'base64');if(b.toString('base64')!==text)fail('UPDATE_ENVELOPE_INVALID');return b;};
 const payload=decode(envelope.payload),signature=decode(envelope.signature);
 if(signature.length!==64||!verify(null,payload,key,signature))fail('UPDATE_SIGNATURE_INVALID');
 let manifest;try{manifest=JSON.parse(payload.toString('utf8'));}catch{fail('UPDATE_METADATA_INVALID');}
 if(canonical(manifest)!==payload.toString('utf8'))fail('UPDATE_METADATA_INVALID');
 if(!exact(manifest,['schema','kind','channel','accountId','deviceIds','releaseId','sequence','issuedAt','expiresAt','protocolVersion','stateVersion','requiredCapabilities','artifacts']))fail('UPDATE_METADATA_INVALID');
 if(manifest.schema!==1||manifest.kind!=='owned-fixture-mjs-v1'||manifest.channel!==UPDATE_CHANNEL||!id(manifest.releaseId)||!Number.isSafeInteger(manifest.sequence)||manifest.sequence<1)fail('UPDATE_METADATA_INVALID');
 if(!Number.isSafeInteger(manifest.issuedAt)||!Number.isSafeInteger(manifest.expiresAt)||manifest.issuedAt<0||manifest.expiresAt<=manifest.issuedAt||manifest.expiresAt-manifest.issuedAt>604800000)fail('UPDATE_METADATA_INVALID');
 if(!allowExpiredInstalled&&(manifest.issuedAt>now+60000||manifest.expiresAt<=now))fail('UPDATE_METADATA_EXPIRED');
 if(!id(manifest.accountId)||manifest.accountId!==accountId)fail('UPDATE_ACCOUNT_MISMATCH');
 if(!Array.isArray(manifest.deviceIds)||!manifest.deviceIds.length||manifest.deviceIds.length>16||!manifest.deviceIds.every(id)||new Set(manifest.deviceIds).size!==manifest.deviceIds.length||!manifest.deviceIds.includes(deviceId))fail('UPDATE_DEVICE_MISMATCH');
 if(manifest.protocolVersion!==1||manifest.stateVersion!==1)fail('UPDATE_COMPATIBILITY_BLOCKED');
 const capabilities=['commands','receipts','browser-media'];
 if(!Array.isArray(manifest.requiredCapabilities)||manifest.requiredCapabilities.length>3||!manifest.requiredCapabilities.every(x=>capabilities.includes(x))||new Set(manifest.requiredCapabilities).size!==manifest.requiredCapabilities.length)fail('UPDATE_METADATA_INVALID');
 if(!Array.isArray(manifest.artifacts)||!manifest.artifacts.length||manifest.artifacts.length>6)fail('UPDATE_METADATA_INVALID');
 const seen=new Set();
 for(const artifact of manifest.artifacts){
  if(!exact(artifact,['platform','arch','sha256','bytes','url'])||!['darwin','win32','linux'].includes(artifact.platform)||!['arm64','x64'].includes(artifact.arch)||typeof artifact.sha256!=='string'||!/^([a-f0-9]{64})$/.test(artifact.sha256)||typeof artifact.url!=='string'||!Number.isSafeInteger(artifact.bytes)||artifact.bytes<1||artifact.bytes>131072)fail('UPDATE_ARTIFACT_INVALID');
  const target=artifact.platform+'/'+artifact.arch;if(seen.has(target))fail('UPDATE_ARTIFACT_AMBIGUOUS');seen.add(target);
  let url;try{url=new URL(artifact.url);}catch{fail('UPDATE_ARTIFACT_INVALID');}
  // This deliberately accepts only the explicitly supplied loopback fixture
  // origin. There is no general remote-code installer in this prototype.
  if(url.origin!==origin||url.hostname!=='127.0.0.1'||url.protocol!=='http:'||url.username||url.password||url.search||url.hash||url.pathname!=='/artifacts/'+artifact.sha256+'.mjs')fail('UPDATE_ARTIFACT_ORIGIN_DENIED');
 }
 const artifact=manifest.artifacts.find(a=>a.platform===platform&&a.arch===arch);if(!artifact)fail('UPDATE_PLATFORM_UNSUPPORTED');
 return {manifest,artifact,digest:sha256(payload)};
}
