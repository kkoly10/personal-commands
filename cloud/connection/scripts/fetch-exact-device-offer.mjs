import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,createPublicKey,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {readPublisherInput} from '../../../agent/src/updates/release-publisher.mjs';
import {verifyReleaseOffer} from '../../../agent/src/updates/release-offer.mjs';
import {ownerModeMatches,syncDirectory} from '../../../agent/src/state-file-platform.mjs';

const fail=code=>{throw Object.assign(Error(code),{code});};
const hash=value=>createHash('sha256').update(value).digest('hex');
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/.test(value);
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
export const usage='--owner-file ABS --trust ABS --hub HTTPS_ORIGIN --channel ID --device-id UUID --platform darwin|win32|linux --arch arm64|x64 --out NEW_ABS';

function optionsFrom(args){
 const required=['--owner-file','--trust','--hub','--channel','--device-id','--platform','--arch','--out'],options={};
 while(args.length){const key=args.shift();if(!required.includes(key)||!args.length||Object.hasOwn(options,key))fail('FLEET_EXACT_OFFER_USAGE');options[key]=args.shift();}
 if(required.some(key=>!options[key])||['--owner-file','--trust','--out'].some(key=>!path.isAbsolute(options[key]))||!id(options['--channel'])||!uuid(options['--device-id'])||!['darwin','win32','linux'].includes(options['--platform'])||!['x64','arm64'].includes(options['--arch']))fail('FLEET_EXACT_OFFER_USAGE');
 let hub;try{hub=new URL(options['--hub']);}catch{fail('FLEET_EXACT_OFFER_USAGE');}
 if(hub.protocol!=='https:'||hub.origin!==options['--hub']||hub.pathname!=='/'||hub.username||hub.password||hub.search||hub.hash)fail('FLEET_EXACT_OFFER_USAGE');
 return options;
}
async function privateOutputParent(file){
 const parent=path.dirname(file),stat=await fs.lstat(parent);
 if(!stat.isDirectory()||stat.isSymbolicLink()||!ownerModeMatches(stat))fail('FLEET_EXACT_OFFER_OUTPUT_INVALID');
 return parent;
}
async function writeNewPrivate(file,value){
 const parent=await privateOutputParent(file),temporary=path.join(parent,'.exact-offer-'+randomUUID());
 let handle;
 try{
  handle=await fs.open(temporary,'wx',0o600);await handle.writeFile(JSON.stringify(value,null,2)+'\n');await handle.sync();await handle.close();handle=null;
  try{await fs.link(temporary,file);}catch(error){if(error.code==='EEXIST')fail('FLEET_EXACT_OFFER_OUTPUT_EXISTS');throw error;}
  await syncDirectory(parent);
 }finally{await handle?.close();await fs.rm(temporary,{force:true});}
}
async function boundedJson(response){
 if(!response?.ok||!response.body?.getReader)fail('FLEET_EXACT_OFFER_FETCH_FAILED');
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>131072)fail('FLEET_EXACT_OFFER_RESPONSE_INVALID');chunks.push(value);}}
 finally{await reader.cancel().catch(()=>{});}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{fail('FLEET_EXACT_OFFER_RESPONSE_INVALID');}
}
export async function fetchExactDeviceOfferMain(args,{fetchImpl=fetch}={}){
 const options=optionsFrom([...args]);
 const owner=JSON.parse((await readPublisherInput(options['--owner-file'],32768,{privateFile:true})).toString('utf8'));
 const trust=JSON.parse((await readPublisherInput(options['--trust'],65536)).toString('utf8'));
 const token=owner.token??owner.owner,hub=options['--hub'],channel=options['--channel'],deviceId=options['--device-id'],platform=options['--platform'],arch=options['--arch'];
 if(typeof token!=='string'||token.length<24||owner.url!==undefined&&owner.url!==hub||trust?.schemaVersion!==1||trust.kind!=='personal-commands-release-trust-v1'||trust.serviceOrigin!==hub||trust.channel!==channel||!Array.isArray(trust.artifactOrigins)||!trust.artifactOrigins.length||!trust.keys||typeof trust.keys!=='object'||Array.isArray(trust.keys))fail('FLEET_EXACT_OFFER_TRUST_INVALID');
 const keys=new Map(Object.entries(trust.keys).map(([keyId,pem])=>{
  if(!id(keyId)||typeof pem!=='string')fail('FLEET_EXACT_OFFER_TRUST_INVALID');
  let key;try{key=createPublicKey(pem);}catch{fail('FLEET_EXACT_OFFER_TRUST_INVALID');}
  if(key.asymmetricKeyType!=='ed25519')fail('FLEET_EXACT_OFFER_TRUST_INVALID');return [keyId,key];
 }));
 if(!keys.size||keys.size>8)fail('FLEET_EXACT_OFFER_TRUST_INVALID');
 const url=new URL('/admin/releases/exact-device-offer',hub);
 url.search=new URLSearchParams({channel,deviceId,arch}).toString();
 let response;try{response=await fetchImpl(url,{method:'GET',redirect:'error',cache:'no-store',headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(15000)});}catch{fail('FLEET_EXACT_OFFER_FETCH_FAILED');}
 const result=await boundedJson(response),accountId=hash(token);
 if(result?.prepared!==true||result.deviceId!==deviceId||result.platform!==platform||result.arch!==arch||!hex(result.headDigest)||!hex(result.digest))fail('FLEET_EXACT_OFFER_RESPONSE_INVALID');
 const accepted=verifyReleaseOffer(result.envelope,{keys,accountId,channel,deviceId,platform,arch,artifactOrigins:trust.artifactOrigins,protocolVersion:1,stateVersion:1});
 if(!accepted.manifest.releaseId.startsWith('targeted-v1-')||accepted.manifest.deviceIds.length!==1||accepted.manifest.deviceIds[0]!==deviceId||accepted.digest!==result.digest||accepted.manifest.releaseId!==result.releaseId||accepted.manifest.sourceCommit!==result.sourceCommit||accepted.manifest.sequence!==result.sequence||accepted.manifest.expiresAt!==result.expiresAt)fail('FLEET_EXACT_OFFER_RESPONSE_INVALID');
 await writeNewPrivate(options['--out'],result.envelope);
 return {prepared:true,deviceId,platform,arch,releaseId:accepted.manifest.releaseId,sourceCommit:accepted.manifest.sourceCommit,sequence:accepted.manifest.sequence,expiresAt:accepted.manifest.expiresAt,headDigest:result.headDigest,digest:accepted.digest,output:options['--out']};
}
async function invokedAsMain(){
 if(!process.argv[1])return false;
 try{return await fs.realpath(process.argv[1])===await fs.realpath(fileURLToPath(import.meta.url));}
 catch{return false;}
}
if(await invokedAsMain()){
 try{console.log(JSON.stringify(await fetchExactDeviceOfferMain(process.argv.slice(2))));}
 catch(error){console.error(JSON.stringify({error:{code:/^[A-Z][A-Z0-9_]{0,95}$/.test(error?.code??'')?error.code:'FLEET_EXACT_OFFER_FAILED'},usage}));process.exitCode=1;}
}
