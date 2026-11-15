import fs from 'node:fs';
import {constants} from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {ownerModeMatches} from '../state-file-platform.mjs';

const hex=/^[a-f0-9]{64}$/;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const identity=s=>[s.dev,s.ino,s.size,s.birthtimeMs,s.mtimeMs,s.ctimeMs,s.uid,s.mode].join(':');
const fail=()=>{throw Object.assign(Error('FROZEN_DOCUMENT_CHECKPOINT_UNAVAILABLE'),{code:'FROZEN_DOCUMENT_CHECKPOINT_UNAVAILABLE'});};

function ownedDirectory(dir){
 const s=fs.lstatSync(dir);
 if(!s.isDirectory()||s.isSymbolicLink()||!ownerModeMatches(s))fail();
 return identity(s);
}
function ownedFile(file,limit){
 let fd;
 try{
  const before=fs.lstatSync(file);
  if(!before.isFile()||before.isSymbolicLink()||!ownerModeMatches(before)||before.size<1||before.size>limit)fail();
  fd=fs.openSync(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  const opened=fs.fstatSync(fd);if(identity(before)!==identity(opened))fail();
  const bytes=fs.readFileSync(fd),after=fs.fstatSync(fd),current=fs.lstatSync(file);
  if(bytes.length!==before.size||identity(opened)!==identity(after)||identity(after)!==identity(current))fail();
  return {bytes,identity:identity(current),sha256:hash(bytes)};
 }finally{if(fd!==undefined)fs.closeSync(fd);}
}
function absent(file){try{fs.lstatSync(file);return false;}catch(error){if(error.code==='ENOENT')return true;throw error;}}
function noPublishingWorker(commandPath){
 if(process.platform!=='darwin')return false;
 // Only office-worker.mjs can publish a document job. Its Python and
 // LibreOffice children write private stage bytes, not output manifests.
 // Inspect process arguments without a shell, and fail closed if process
 // enumeration is unavailable or truncated.
 const listing=execFileSync('/bin/ps',['-ww','-axo','pid=,command='],{encoding:'utf8',timeout:5000,maxBuffer:4*1024*1024});
 if(typeof listing!=='string'||!listing.endsWith('\n'))fail();
 return !listing.split('\n').some(line=>line.includes('office-worker.mjs')&&line.includes(commandPath));
}

// An unpublished document command can remain replay-fenced without preventing
// agent replacement when its publisher has ended and none of its outputs were
// published. This does not declare the document operation successful or delete
// private stage files. A future documents.verify/generate still reconciles it.
export function observeFrozenUnpublishedDocument({job,stateDir,workerStopped=noPublishingWorker}={}){
 if(typeof job!=='string'||typeof stateDir!=='string'||!path.isAbsolute(stateDir)||path.resolve(stateDir)!==stateDir||path.dirname(job)!==path.join(stateDir,'documents')||!hex.test(path.basename(job)))fail();
 const root=path.join(stateDir,'documents'),rootIdentity=ownedDirectory(root),jobIdentity=ownedDirectory(job);
 if(!absent(path.join(job,'confirmed.json')))return null;
 let request,command;
 try{request=ownedFile(path.join(job,'request.json'),8*1024*1024);command=ownedFile(path.join(job,'command.json'),8*1024*1024);}
 catch(error){if(error.code==='ENOENT')return null;throw error;}
 let c;try{c=JSON.parse(command.bytes);}catch{fail();}
 const runId=hash(Buffer.from(job)).slice(0,32);
 if(c?.version!==1||c.runId!==runId||c.inputSha256!==request.sha256||c.stageRoot!==path.join(job,'stage')||typeof c.outputRoot!=='string'||!path.isAbsolute(c.outputRoot)||path.resolve(c.outputRoot)!==c.outputRoot||c.path!==path.join(c.outputRoot,'office-'+runId+'.json')||typeof c.spec?.kind!=='string')fail();
 let stageIdentity;
 try{stageIdentity=ownedDirectory(c.stageRoot);}catch(error){if(error.code==='ENOENT')return null;throw error;}
 const work=path.join(c.stageRoot,'work');
 let workIdentity=null;
 if(!absent(work)){workIdentity=ownedDirectory(work);if(!absent(path.join(work,'ready.json')))return null;}
 const legacy=path.join(c.stageRoot,'office-'+command.sha256);
 if(!absent(legacy)){ownedDirectory(legacy);if(!absent(path.join(legacy,'ready.json')))return null;}
 let output;
 try{output=fs.realpathSync(c.outputRoot);}catch(error){if(error.code==='ENOENT')return null;throw error;}
 if(output!==c.outputRoot||!fs.statSync(output).isDirectory()||!absent(c.path))return null;
 const outputNames=fs.readdirSync(output);
 if(outputNames.some(name=>name.startsWith('office-'+runId+'-')))return null;
 if(workerStopped(path.join(job,'command.json'))!==true)return null;
 return Object.freeze({job,stateDir,rootIdentity,jobIdentity,stageIdentity,workIdentity,requestIdentity:request.identity,requestSha256:request.sha256,commandIdentity:command.identity,commandSha256:command.sha256,outputRoot:output,outputIdentity:identity(fs.lstatSync(output)),runId,basis:'frozen_unpublished_document',automaticResumeFenced:true});
}

export function recheckFrozenUnpublishedDocuments(proofs){
 if(!Array.isArray(proofs)||proofs.length>10000)fail();
 for(const prior of proofs){
  if(prior?.basis!=='frozen_unpublished_document'||prior.automaticResumeFenced!==true)fail();
  const current=observeFrozenUnpublishedDocument({job:prior.job,stateDir:prior.stateDir});
  if(!current||JSON.stringify(current)!==JSON.stringify(prior))fail();
 }
}
