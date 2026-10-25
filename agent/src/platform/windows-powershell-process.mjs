import fs from 'node:fs/promises';
import path from 'node:path';
import {PolicyError} from '../errors.mjs';
import {assertAllowedPath} from '../path-policy.mjs';

const unsupported=()=>new PolicyError('Use a noninteractive Windows PowerShell -Command, -EncodedCommand or -File invocation. Interactive shells use terminal.start.','POWERSHELL_INVOCATION_UNSUPPORTED');
const switches=new Set(['-nologo','-noprofile','-noninteractive','-sta','-mta']);
const executionPolicies=new Set(['bypass','default','remotesigned','allsigned','restricted','unrestricted']);

// This is a trusted-owner host execution adapter, not a PowerShell sandbox.
// It only makes the existing command checks inspect the source actually passed
// to the system PowerShell, including UTF-16 encoded commands and script files.
export async function windowsPowerShellProcessSource(config,args){
 const expected=path.win32.join(process.env.SystemRoot??'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
 if((config.platform??process.platform)!=='win32'||!path.win32.isAbsolute(args.executable??'')||path.win32.normalize(args.executable).toLowerCase()!==expected.toLowerCase())throw new PolicyError('Only the absolute system Windows PowerShell executable is supported by this process adapter.','EXECUTABLE_DENIED');
 if(config.mode!=='full')throw new PolicyError('Windows PowerShell process execution requires Full Control.','FULL_MODE_REQUIRED');
 if(config.enableHostShell!==true)throw new PolicyError('Windows PowerShell requires the existing host-shell permission.','CAPABILITY_DISABLED');
 if(args.interactive===true)throw unsupported();
 const argv=args.args??[];
 for(let index=0;index<argv.length;index++){
  const flag=argv[index].toLowerCase();
  if(switches.has(flag))continue;
  if(flag==='-executionpolicy'){
   if(!executionPolicies.has((argv[++index]??'').toLowerCase()))throw unsupported();
   continue;
  }
  if(flag==='-windowstyle'){
   if(!['hidden','normal','minimized','maximized'].includes((argv[++index]??'').toLowerCase()))throw unsupported();
   continue;
  }
  const value=argv[index+1];
  if(typeof value!=='string'||value===''||value==='-')throw unsupported();
  if(flag==='-command'){
   if(index+2!==argv.length||value.length>65536||value.includes('\0'))throw unsupported();
   return value;
  }
  if(flag==='-encodedcommand'){
   if(index+2!==argv.length||value.length>174768||value.length%4!==0||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value))throw unsupported();
   const bytes=Buffer.from(value,'base64');
   if(bytes.length===0||bytes.length%2!==0)throw unsupported();
   let source;try{source=new TextDecoder('utf-16le',{fatal:true}).decode(bytes);}catch{throw unsupported();}
   if(source.length>65536||source.includes('\0'))throw unsupported();
   return source;
  }
  if(flag==='-file'){
   if(path.win32.extname(value).toLowerCase()!=='.ps1')throw unsupported();
   const file=await assertAllowedPath(path.resolve(args.cwd??process.cwd(),value),config,{mustExist:true});
   const handle=await fs.open(file,'r');
   try{
    const stat=await handle.stat();
    if(!stat.isFile()||stat.size>131072)throw unsupported();
    const buffer=Buffer.alloc(131073);let length=0;
    while(length<buffer.length){const read=await handle.read(buffer,length,buffer.length-length,null);if(read.bytesRead===0)break;length+=read.bytesRead;}
    if(length>131072)throw unsupported();const bytes=buffer.subarray(0,length);
    let source;
    if(bytes[0]===0xff&&bytes[1]===0xfe)source=new TextDecoder('utf-16le',{fatal:true}).decode(bytes);
    else if(bytes[0]===0xfe&&bytes[1]===0xff)source=new TextDecoder('utf-16be',{fatal:true}).decode(bytes);
    else source=bytes.toString('utf8').replace(/^\uFEFF/,'');
    if(source.length>65536||source.includes('\0'))throw unsupported();
    return source;
   }finally{await handle.close();}
  }
  throw unsupported();
 }
 throw unsupported();
}
