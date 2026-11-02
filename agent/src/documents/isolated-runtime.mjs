import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {AgentError} from '../errors.mjs';
import {configureRetainedNativePaths,retainedNativeEnvironment} from '../updates/native-paths.mjs';

const macNativeFiles=['bin/komlan-ax','bin/native-build.json','native/Accessibility.swift','bin/komlan-dialogs','bin/system-dialog-build.json','native/SystemDialogs.swift','bin/pc-document-ocr','bin/document-ocr-build.json','native/DocumentOCR.swift'];
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===keys.slice().sort().join(',');
const invalidNativeConfiguration=()=>{throw new AgentError('Document worker native configuration is invalid.','DOCUMENT_NATIVE_CONFIGURATION_INVALID');};
function validateDocumentNativePins(value){
 if(!exact(value,['root','files'])||typeof value.root!=='string'||!path.isAbsolute(value.root)||path.resolve(value.root)!==value.root||/[\x00-\x1f\x7f]/.test(value.root)||!Array.isArray(value.files)||value.files.length!==macNativeFiles.length)invalidNativeConfiguration();
 const rows=new Map();
 for(const row of value.files){
  if(!exact(row,['path','sha256','size'])||!macNativeFiles.includes(row.path)||rows.has(row.path)||!/^[a-f0-9]{64}$/.test(row.sha256??'')||!Number.isSafeInteger(row.size)||row.size<1||row.size>4*1024*1024)invalidNativeConfiguration();
  rows.set(row.path,{...row});
 }
 if(macNativeFiles.some(name=>!rows.has(name)))invalidNativeConfiguration();
 return {root:value.root,files:macNativeFiles.map(name=>rows.get(name))};
}

// This argument is constructed from this parent's configured pins only. Neither
// document input/options nor an inherited PC_RETAINED_NATIVE_PINS can supply it.
export function documentWorkerNativeArgument(){
 const selected=retainedNativeEnvironment().PC_RETAINED_NATIVE_PINS;
 return selected===undefined?'null':JSON.stringify(validateDocumentNativePins(JSON.parse(selected)));
}
let workerNativeInitialized=false;
export function initializeDocumentWorkerNativePaths(argument='null'){
 if(workerNativeInitialized)invalidNativeConfiguration();workerNativeInitialized=true;
 if(typeof argument!=='string'||Buffer.byteLength(argument)>16384)invalidNativeConfiguration();
 let value;try{value=JSON.parse(argument);}catch{invalidNativeConfiguration();}
 if(value===null)return;
 const pins=validateDocumentNativePins(value);
 configureRetainedNativePaths(pins);
}

// Document codecs use one independently installed Python environment. These
// variables belong to other interpreters/UNO sessions, not to the chosen one.
const foreignRuntimeVariable=name=>/^(?:PYTHON|DYLD_)/i.test(name)||/^(?:UNO_PATH|URE_.*|LD_LIBRARY_PATH|LD_PRELOAD)$/i.test(name);
export function documentEnvironment(inherited=process.env){
 const env={...inherited};for(const key of Object.keys(env))if(foreignRuntimeVariable(key))delete env[key];delete env.PC_RETAINED_NATIVE_PINS;return {...env,...retainedNativeEnvironment()};
}
// ProcessManager merges overrides into its parent environment. Undefined is
// intentional: Node omits these keys when constructing the child's environment.
export function documentEnvironmentOverrides(inherited=process.env){
 return {...Object.fromEntries(Object.keys(inherited).filter(foreignRuntimeVariable).map(key=>[key,undefined])),...retainedNativeEnvironment()};
}

const privateHelper=executable=>{
 const normalized=String(executable).replaceAll('\\','/');
 return /(?:^|\/)LibreOfficePython(?:\.exe)?$/i.test(normalized)||/\/(?:LibreOffice\.app\/Contents|LibreOfficePython\.framework)\//i.test(normalized);
};
export async function assertDocumentPython(executable,{cwd=process.cwd(),env=process.env}={}){
 if(typeof executable!=='string'||!executable.trim())throw new AgentError('Select an independent document Python environment.','DOCUMENT_PYTHON_INVALID');
 const reject=()=>{throw new AgentError('LibreOffice private Python helpers are not standalone document backends. Use the configured independent Python environment and soffice renderer.','DOCUMENT_PYTHON_HELPER_UNSUPPORTED');};
 if(privateHelper(executable))reject();
 const direct=path.isAbsolute(executable)||/[\\/]/.test(executable);
 const candidates=direct?[path.resolve(cwd,executable)]:(env.PATH??'').split(path.delimiter).map(dir=>path.resolve(cwd,dir,executable));
 for(const candidate of candidates){
  let real;try{
   // execvp skips non-executable PATH entries; inspect the same actual choice.
   if(!(await fs.stat(candidate)).isFile())continue;
   if(!direct&&process.platform!=='win32')await fs.access(candidate,constants.X_OK);
   real=await fs.realpath(candidate);
  }catch(e){if(['ENOENT','ENOTDIR',...(!direct?['EACCES']:[])].includes(e.code))continue;throw e;}
  if(privateHelper(real))reject();
  break;
 }
}

// -I also removes the script directory. Restore only our fixed codec's sibling
// directory, never the input/output directory, so relative codec imports work.
const scriptBootstrap="import os,runpy,sys\nscript=os.path.abspath(sys.argv[1])\nsys.argv=sys.argv[1:]\nsys.path.insert(0,os.path.dirname(script))\nrunpy.run_path(script,run_name='__main__')";
export function isolatedPythonArguments(args){
 if(args[0]==='-c')return ['-I','-B',...args];
 if(!path.isAbsolute(args[0]??''))throw new AgentError('Document codecs require an absolute script path.','DOCUMENT_PYTHON_INVOCATION_INVALID');
 return ['-I','-B','-c',scriptBootstrap,...args];
}
