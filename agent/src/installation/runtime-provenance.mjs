import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';

// Diagnostics only. This record is deliberately separate from RELEASE.json:
// overlay composition must never change consent or become publisher attestation.
const sourceParts=['src','scripts','protocol','package.json','package-lock.json'];
const nativeParts=['native','bin/windows'];
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const fail=()=>{throw new Error('RUNTIME_PROVENANCE_INVALID');};
const hashPattern=/^[a-f0-9]{64}$/;
async function regular(file){
 const stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink())fail();
 return fs.readFile(file);
}
async function inventory(root,parts){
 const files=[];
 async function walk(relative){
  const file=path.join(root,...relative.split('/')),s=await fs.lstat(file);
  if(s.isSymbolicLink())fail();
  if(s.isDirectory())for(const name of (await fs.readdir(file)).sort())await walk(relative+'/'+name);
  else if(s.isFile()){const b=await regular(file);files.push({path:relative,size:b.length,sha256:sha(b)});}
  else fail();
 }
 for(const part of parts)await walk(part);
 return files.sort((a,b)=>a.path.localeCompare(b.path,'en'));
}
function validList(entries){
 if(!Array.isArray(entries)||!entries.length)fail();
 const names=new Set();
 for(const e of entries){
  if(!e||typeof e.path!=='string'||e.path.split('/').some(x=>!x||x==='.'||x==='..')||/[\\\x00-\x1f:]/.test(e.path)||!Number.isSafeInteger(e.size)||e.size<0||!hashPattern.test(e.sha256)||names.has(e.path))fail();
  names.add(e.path);
 }
 return [...entries].sort((a,b)=>a.path.localeCompare(b.path,'en'));
}
function equalInventory(expected,actual){
 const e=validList(expected);if(e.length!==actual.length)fail();
 for(let i=0;i<e.length;i++)if(e[i].path!==actual[i].path||e[i].size!==actual[i].size||e[i].sha256!==actual[i].sha256)fail();
}
export async function writeRuntimeProvenance(root,{sourceCommit,nativeBase,nativeRebuilt=false}){
 if(typeof sourceCommit!=='string'||!/^[a-f0-9]{40}$/.test(sourceCommit)||typeof nativeBase!=='string'||!nativeBase)fail();
 const sourceFiles=await inventory(root,sourceParts),nativeFiles=await inventory(root,nativeParts);
 const record={schemaVersion:2,composition:nativeRebuilt?'source-overlay-with-rebuilt-native':'source-overlay-with-preserved-native',sourceCommit,nativeBase,createdAt:new Date().toISOString(),sourceFiles,nativeFiles};
 await fs.writeFile(path.join(root,'RUNTIME-OVERLAY.json'),JSON.stringify(record,null,2)+'\n',{flag:'wx',mode:0o600});
 return readRuntimeProvenance(root);
}
export async function readRuntimeProvenance(root){
 const base={immutableRelease:false,publisherAuthenticated:false};
 let raw;
 try{raw=await regular(path.join(root,'RUNTIME-OVERLAY.json'));}
 catch(e){return e.code==='ENOENT'?{...base,state:'unrecorded',sourceVerified:false,nativeVerified:false}:{...base,state:'invalid',reasonCode:'RUNTIME_PROVENANCE_INVALID',sourceVerified:false,nativeVerified:false};}
 try{
  if(raw.length>5*1024*1024)fail();
  const m=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,''));
  if(typeof m.sourceCommit!=='string'||!/^[a-f0-9]{40}$/.test(m.sourceCommit))fail();
  if(m.schemaVersion===1){
   if(m.nativePreserved!==true||!m.nativeSha256||typeof m.nativeSha256!=='object'||Array.isArray(m.nativeSha256))fail();
   const names=Object.keys(m.nativeSha256);if(!names.includes('DesktopAgent.exe')||!names.includes('ProcessHost.exe'))fail();
   for(const name of names){if(!/^[A-Za-z0-9_-]+\.exe$/.test(name)||!hashPattern.test(String(m.nativeSha256[name]).toLowerCase()))fail();if(sha(await regular(path.join(root,'bin','windows',name)))!==m.nativeSha256[name].toLowerCase())fail();}
   return {...base,state:'legacy_metadata',composition:'source-overlay-with-preserved-native',sourceCommit:m.sourceCommit,sourceVerified:false,nativeVerified:true,reasonCode:'LEGACY_SOURCE_INVENTORY_MISSING'};
  }
  if(m.schemaVersion!==2||!['source-overlay-with-preserved-native','source-overlay-with-rebuilt-native'].includes(m.composition)||typeof m.createdAt!=='string'||!Number.isFinite(Date.parse(m.createdAt)))fail();
  equalInventory(m.sourceFiles,await inventory(root,sourceParts));equalInventory(m.nativeFiles,await inventory(root,nativeParts));
  return {...base,state:'verified',composition:m.composition,sourceCommit:m.sourceCommit,createdAt:m.createdAt,sourceVerified:true,nativeVerified:true,sourceFileCount:m.sourceFiles.length,nativeFileCount:m.nativeFiles.length,integrityBasis:'local_install_record'};
 }catch{return {...base,state:'invalid',reasonCode:'RUNTIME_PROVENANCE_INVALID',sourceVerified:false,nativeVerified:false};}
}
