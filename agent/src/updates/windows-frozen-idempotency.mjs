import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash,createPublicKey} from 'node:crypto';
import {ownerModeMatches} from '../state-file-platform.mjs';
import {canonical,sha256,updateError} from './prototype-manifest.mjs';
import {validCommandOutcome} from '../command-outcome.mjs';
import {verifyRetainedReleaseOffer} from './release-offer.mjs';

const fail=code=>{throw updateError(code);};
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===keys.slice().sort().join(',');
export const windowsFrozenCheckpointFile=config=>path.join(config.stateDir,'frozen-idempotency-checkpoint.json');
export const frozenReceiptMetadata=row=>JSON.stringify([row.operationId,row.tool,row.fingerprint,row.status,row.ts,row.resultHash??null,row.executionOutcome??null]);
export const frozenReceiptDigest=row=>createHash('sha256').update(frozenReceiptMetadata(row)).digest('hex');

function terminalUnconfirmed(row){
 return row.tool==='terminal.app_run'&&(row.status!=='completed'||!row.executionOutcome||row.executionOutcome.pending||row.executionOutcome.status==='running'||row.executionOutcome.exitCode===null);
}
export function collectWindowsFrozenRows(receipts){
 if(!(receipts instanceof Map))fail('WINDOWS_REPAIR_HISTORY_INVALID');
 const frozen=[];
 for(const row of receipts.values()){
  const blocked=row.status==='reserved'||terminalUnconfirmed(row);
  if(!blocked)continue;
  const reservedClick=row.tool==='ui.click_element'&&row.status==='reserved'&&row.executionOutcome===undefined&&row.resultHash===undefined;
  const completedTerminal=row.tool==='terminal.app_run'&&row.status==='completed'&&hex(row.resultHash)&&validCommandOutcome(row.executionOutcome)&&row.executionOutcome.pending===true&&row.executionOutcome.status==='unknown'&&row.executionOutcome.exitCode===null&&row.executionOutcome.successful===false;
  if(!reservedClick&&!completedTerminal)fail('WINDOWS_REPAIR_OPERATION_ACTIVE_OR_UNCONFIRMED');
  frozen.push({operationId:row.operationId,tool:row.tool,metadataSha256:frozenReceiptDigest(row)});
 }
 frozen.sort((a,b)=>a.operationId.localeCompare(b.operationId));
 if(frozen.length>16)fail('WINDOWS_REPAIR_OPERATION_ACTIVE_OR_UNCONFIRMED');
 return frozen;
}
function validateRows(rows){
 if(!Array.isArray(rows)||rows.length>16)fail('WINDOWS_FROZEN_CHECKPOINT_INVALID');
 let previous='';
 for(const row of rows){
  if(!exact(row,['operationId','tool','metadataSha256'])||typeof row.operationId!=='string'||!row.operationId||row.operationId.length>256||!['ui.click_element','terminal.app_run'].includes(row.tool)||!hex(row.metadataSha256)||row.operationId<=previous)fail('WINDOWS_FROZEN_CHECKPOINT_INVALID');
  previous=row.operationId;
 }
 return rows;
}
async function privateJson(file,maxBytes){
 let handle;
 try{
  const stat=await fs.lstat(file);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size<1||stat.size>maxBytes||!ownerModeMatches(stat))fail('WINDOWS_FROZEN_CHECKPOINT_INVALID');
  handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  const opened=await handle.stat();
  if(!opened.isFile()||!ownerModeMatches(opened)||opened.dev!==stat.dev||opened.ino!==stat.ino||opened.size!==stat.size||opened.mtimeMs!==stat.mtimeMs||opened.ctimeMs!==stat.ctimeMs)fail('WINDOWS_FROZEN_CHECKPOINT_CHANGED');
  const bytes=await handle.readFile(),after=await handle.stat(),current=await fs.lstat(file);
  if(bytes.length!==stat.size||after.ino!==stat.ino||after.dev!==stat.dev||after.size!==stat.size||after.mtimeMs!==stat.mtimeMs||after.ctimeMs!==stat.ctimeMs||!ownerModeMatches(after)||current.ino!==stat.ino||current.dev!==stat.dev||current.isSymbolicLink()||!ownerModeMatches(current)||current.size!==stat.size||current.mtimeMs!==stat.mtimeMs||current.ctimeMs!==stat.ctimeMs)fail('WINDOWS_FROZEN_CHECKPOINT_CHANGED');
  try{return JSON.parse(bytes);}catch{fail('WINDOWS_FROZEN_CHECKPOINT_INVALID');}
 }finally{await handle?.close();}
}
export function makeWindowsFrozenCheckpoint({repairId,accountId,deviceId,recordChecksum,originalJournalSha256,rows}){
 if(!uuid(repairId)||![accountId,recordChecksum,originalJournalSha256].every(hex)||!uuid(deviceId))fail('WINDOWS_FROZEN_CHECKPOINT_INVALID');
 validateRows(rows);
 const body={schemaVersion:1,kind:'windows-cold-frozen-idempotency-v1',repairId,accountId,deviceId,recordChecksum,originalJournalSha256,rows};
 return {...body,checksum:sha256(canonical(body))};
}
async function retainedTrust(config,checkpoint){
 const bootstrap=await privateJson(path.join(config.stateDir,'fleet-updater','bootstrap.json'),262144),{checksum,...body}=bootstrap??{};
 if(checksum!==sha256(canonical(body))||bootstrap.schemaVersion!==1||bootstrap.accountId!==checkpoint.accountId||bootstrap.deviceId!==checkpoint.deviceId||bootstrap.channel!=='owner-development'||!bootstrap.keys||typeof bootstrap.keys!=='object'||Array.isArray(bootstrap.keys)||Object.keys(bootstrap.keys).length<1||Object.keys(bootstrap.keys).length>8||!Array.isArray(bootstrap.artifactOrigins))fail('WINDOWS_FROZEN_CHECKPOINT_INVALID');
 const keys=new Map();for(const [id,pem] of Object.entries(bootstrap.keys)){
  if(!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/.test(id)||typeof pem!=='string'||pem.length>4096||!pem.startsWith('-----BEGIN PUBLIC KEY-----'))fail('WINDOWS_FROZEN_CHECKPOINT_INVALID');
  let key;try{key=createPublicKey(pem);}catch{fail('WINDOWS_FROZEN_CHECKPOINT_INVALID');}if(key.asymmetricKeyType!=='ed25519')fail('WINDOWS_FROZEN_CHECKPOINT_INVALID');keys.set(id,key);
 }
 return {keys,accountId:checkpoint.accountId,deviceId:checkpoint.deviceId,channel:bootstrap.channel,artifactOrigins:bootstrap.artifactOrigins,platform:'win32',arch:'x64',protocolVersion:1,stateVersion:1};
}
export async function loadWindowsFrozenCheckpoint(config,{connectionStateDir=config.deviceConnectionStateDir}={}){
 const file=windowsFrozenCheckpointFile(config);
 let checkpoint;
 try{checkpoint=await privateJson(file,32768);}catch(error){if(error.code==='ENOENT')return null;throw error;}
 const {checksum,...body}=checkpoint??{};
 if(!exact(checkpoint,['schemaVersion','kind','repairId','accountId','deviceId','recordChecksum','originalJournalSha256','rows','checksum'])||checksum!==sha256(canonical(body))||checkpoint.schemaVersion!==1||checkpoint.kind!=='windows-cold-frozen-idempotency-v1'||!uuid(checkpoint.repairId)||![checkpoint.accountId,checkpoint.recordChecksum,checkpoint.originalJournalSha256].every(hex)||!uuid(checkpoint.deviceId))fail('WINDOWS_FROZEN_CHECKPOINT_INVALID');
 validateRows(checkpoint.rows);
 if(typeof connectionStateDir!=='string'||!path.isAbsolute(connectionStateDir))fail('WINDOWS_FROZEN_CHECKPOINT_INVALID');
 const record=await privateJson(path.join(connectionStateDir,'operator-cold-repairs-windows',checkpoint.repairId+'.json'),1024*1024),{checksum:recordChecksum,...recordBody}=record??{};
 const channel=await privateJson(path.join(connectionStateDir,'release-channel.json'),262144),{checksum:channelChecksum,...channelBody}=channel??{};
 if(channelChecksum!==sha256(canonical(channelBody))||channel.accountId!==checkpoint.accountId||channel.deviceId!==checkpoint.deviceId||channel.channel!==record.channel||!Number.isSafeInteger(channel.highestSequence)||channel.highestSequence<1||!hex(channel.highestDigest))fail('WINDOWS_FROZEN_CHECKPOINT_INVALID');
 if(recordChecksum!==checkpoint.recordChecksum||recordChecksum!==sha256(canonical(recordBody))||!['windows-operator-cold-fleet-recovery-v1','windows-operator-cold-fleet-repair-v1'].includes(record.kind)||record.repairId!==checkpoint.repairId||record.accountId!==checkpoint.accountId||record.deviceId!==checkpoint.deviceId||record.history?.idempotencySha256!==checkpoint.originalJournalSha256||JSON.stringify(record.history?.frozenIdempotency)!==JSON.stringify(checkpoint.rows)||record.boundary?.visibleTerminalProcesses!==0||record.boundary?.oldOwnedProcesses!==0||record.cleanRuntimeCustodyClaimed!==false)fail('WINDOWS_FROZEN_CHECKPOINT_INVALID');
 const trust=await retainedTrust(config,checkpoint);
 if(!record.target?.input||!channel.selected?.input||typeof record.target.input.root!=='string'||!path.isAbsolute(record.target.input.root)||typeof channel.selected.input.root!=='string'||!path.isAbsolute(channel.selected.input.root)||!hex(record.target.digest)||!hex(channel.selected.digest))fail('WINDOWS_FROZEN_CHECKPOINT_INVALID');
 let target,current;try{target=verifyRetainedReleaseOffer(record.target.input.envelope,trust,record.target.digest);current=verifyRetainedReleaseOffer(channel.selected.input.envelope,trust,channel.selected.digest);}catch{fail('WINDOWS_FROZEN_CHECKPOINT_INVALID');}
 if(target.manifest.sequence>channel.highestSequence||current.manifest.sequence<target.manifest.sequence||current.manifest.sequence>channel.highestSequence||current.manifest.sequence===channel.highestSequence&&channel.highestDigest!==current.digest||current.manifest.sequence===target.manifest.sequence&&(current.digest!==target.digest||canonical(channel.selected.input)!==canonical(record.target.input))||channel.selected.operatorRepairId!==undefined&&channel.selected.operatorRepairId!==checkpoint.repairId)fail('WINDOWS_FROZEN_CHECKPOINT_INVALID');
 return {checkpoint,rows:new Map(checkpoint.rows.map(row=>[row.operationId,row]))};
}
export function frozenRowMatches(rows,row){
 const expected=rows?.get(row?.operationId);
 return Boolean(expected&&expected.tool===row.tool&&expected.metadataSha256===frozenReceiptDigest(row));
}
