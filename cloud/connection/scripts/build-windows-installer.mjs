// NSIS is a build-only packaging codec, not a recipient dependency or agent.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {verifyCompanion} from '../../../agent/src/companion/package.mjs';
const opts={},args=process.argv.slice(2);
try{
 while(args.length){const flag=args.shift();if(!['--payload','--output','--makensis'].includes(flag)||!args.length||opts[flag.slice(2)])throw Object.assign(Error(),{code:'USAGE'});opts[flag.slice(2)]=args.shift();}
 if(!opts.payload||!opts.output||!opts.makensis||!path.isAbsolute(opts.output))throw Object.assign(Error(),{code:'USAGE'});
 const payload=await fs.realpath(opts.payload),verified=await verifyCompanion(payload),meta=JSON.parse(await fs.readFile(path.join(payload,'COMPANION.json'),'utf8'));
 if(meta.platform!=='win32'||meta.windowsService!==true||meta.sourceDirty!==false)throw Object.assign(Error(),{code:'CLEAN_WINDOWS_SERVICE_PACKAGE_REQUIRED'});
 await fs.mkdir(opts.output,{recursive:true});
 const output=path.join(await fs.realpath(opts.output),`PersonalCommands-Setup-${verified.sourceCommit.slice(0,12)}-x64.exe`);
 try{await fs.lstat(output);throw Object.assign(Error(),{code:'INSTALLER_OUTPUT_EXISTS'});}catch(e){if(e.code!=='ENOENT')throw e;}
 const prefix=process.platform==='win32'?'/':'-',script=fileURLToPath(new URL('../installer/windows/PersonalCommands.nsi',import.meta.url));
 const compile=spawnSync(opts.makensis,[prefix+'V3',prefix+'DPAYLOAD='+payload,prefix+'DOUTPUT='+output,prefix+'DRELEASE='+verified.sourceCommit,script],{encoding:'utf8',windowsHide:true});
 if(compile.error||compile.status!==0){console.error(compile.stdout,compile.stderr);throw Object.assign(Error(),{code:'NSIS_BUILD_FAILED'});}
 const bytes=await fs.readFile(output);if(bytes.subarray(0,2).toString()!=='MZ')throw Object.assign(Error(),{code:'INSTALLER_PE_INVALID'});
 const report={schemaVersion:1,sourceCommit:verified.sourceCommit,payloadTreeDigest:verified.treeDigest,installer:output,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),publisherAuthenticated:false,distribution:'development',recipientRequiresDeveloperTools:false,windows10Qualified:false,productionPublished:false};
 await fs.writeFile(output+'.json',JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(report,null,2));
}catch(e){console.error(JSON.stringify({error:{code:e.code??'INSTALLER_BUILD_FAILED'},usage:'node build-windows-installer.mjs --payload <verified Windows service package> --output <candidate directory> --makensis <NSIS compiler>'}));process.exitCode=1;}
