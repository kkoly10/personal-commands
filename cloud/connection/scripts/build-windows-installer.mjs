// NSIS is a build-only packaging codec, not a recipient dependency or agent.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {verifyCompanion} from '../../../agent/src/companion/package.mjs';
import {readSigningConfig,finalizerCommand,signOrVerify} from './windows-signing.mjs';
import {prepareSignedPayload,verifyPayloadSignatures} from './prepare-windows-signed-payload.mjs';
import {assertWindowsHashBoundScriptEol} from './windows-hash-bound-scripts.mjs';
const opts={},args=process.argv.slice(2);
try{
 while(args.length){const flag=args.shift();if(!['--payload','--output','--makensis','--signing-config'].includes(flag)||!args.length||opts[flag.slice(2)])throw Object.assign(Error(),{code:'USAGE'});opts[flag.slice(2)]=args.shift();}
 if(!opts.payload||!opts.output||!opts.makensis||!path.isAbsolute(opts.output))throw Object.assign(Error(),{code:'USAGE'});
 let payload=await fs.realpath(opts.payload),verified=await verifyCompanion(payload);const meta=JSON.parse(await fs.readFile(path.join(payload,'COMPANION.json'),'utf8'));
 if(meta.platform!=='win32'||meta.windowsService!==true||meta.sourceDirty!==false)throw Object.assign(Error(),{code:'CLEAN_WINDOWS_SERVICE_PACKAGE_REQUIRED'});
 await assertWindowsHashBoundScriptEol(payload);
 const configFile=opts['signing-config']?await fs.realpath(opts['signing-config']):null;
 const signingConfig=configFile?await readSigningConfig(configFile):null;
 if(configFile&&process.platform!=='win32')throw Object.assign(Error(),{code:'SIGNING_WINDOWS_HOST_REQUIRED'});
 await fs.mkdir(opts.output,{recursive:true});
 const output=path.join(await fs.realpath(opts.output),`PersonalCommands-Setup-${verified.sourceCommit.slice(0,12)}-x64.exe`);
 try{await fs.lstat(output);throw Object.assign(Error(),{code:'INSTALLER_OUTPUT_EXISTS'});}catch(e){if(e.code!=='ENOENT')throw e;}
 let signedStage=null;
 if(configFile){signedStage=await prepareSignedPayload({payload,output:path.join(await fs.realpath(opts.output),'signing-'+randomUUID()),configFile});payload=signedStage.payload;verified=await verifyCompanion(payload);}
 const uninstaller=path.join(await fs.realpath(opts.output),'Signed-Uninstall-'+verified.sourceCommit.slice(0,12)+'.exe');
 const prefix=process.platform==='win32'?'/':'-',script=fileURLToPath(new URL('../installer/windows/PersonalCommands.nsi',import.meta.url));
 const signingFlags=configFile?[prefix+'DSIGN_UNINSTALLER='+finalizerCommand({configFile,receiptFile:uninstaller+'.build.json',copyTo:uninstaller}),prefix+'DSIGN_INSTALLER='+finalizerCommand({configFile,receiptFile:output+'.signature.json'})]:[];
 const compile=spawnSync(opts.makensis,[prefix+'V3',prefix+'DPAYLOAD='+payload,prefix+'DOUTPUT='+output,prefix+'DRELEASE='+verified.sourceCommit,...signingFlags,script],{encoding:'utf8',windowsHide:true,timeout:600000});
 if(compile.error||compile.status!==0){console.error(compile.stdout,compile.stderr);throw Object.assign(Error(),{code:'NSIS_BUILD_FAILED'});}
 const bytes=await fs.readFile(output);if(bytes.subarray(0,2).toString()!=='MZ')throw Object.assign(Error(),{code:'INSTALLER_PE_INVALID'});
 let signatures=null;
 if(configFile){
  const options={configFile,expectedSubject:signingConfig.expectedSubject,verifyOnly:true};
  const installer=await signOrVerify(output,options),uninstall=await signOrVerify(uninstaller,options),payloadCheck=await verifyPayloadSignatures(payload,configFile);
  if(installer.sha256!==createHash('sha256').update(bytes).digest('hex'))throw Object.assign(Error(),{code:'SIGNING_INSTALLER_CHANGED'});
  if(payloadCheck.verified.treeDigest!==verified.treeDigest)throw Object.assign(Error(),{code:'SIGNING_PAYLOAD_CHANGED'});
  const hook=JSON.parse(await fs.readFile(uninstaller+'.build.json','utf8'));
  if(hook.sha256!==uninstall.sha256||hook.subject!==uninstall.subject)throw Object.assign(Error(),{code:'SIGNING_UNINSTALLER_CHANGED'});
  signatures={installer,uninstaller:uninstall,payload:payloadCheck.receipts,embeddedUninstallerSignedDuringBuild:true,embeddedUninstallerInstalledReadbackVerified:false};
 }
 const report={schemaVersion:1,sourceCommit:verified.sourceCommit,payloadTreeDigest:verified.treeDigest,installer:output,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),publisherAuthenticated:!!signatures,distribution:signatures?'publisher-signed-candidate':'development',recipientRequiresDeveloperTools:false,windows10Qualified:false,productionPublished:false,signatures};
 await fs.writeFile(output+'.json',JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(report,null,2));
}catch(e){console.error(JSON.stringify({error:{code:e.code??'INSTALLER_BUILD_FAILED'},usage:'node build-windows-installer.mjs --payload <verified Windows service package> --output <candidate directory> --makensis <NSIS compiler> [--signing-config <build-host JSON>]'}));process.exitCode=1;}
