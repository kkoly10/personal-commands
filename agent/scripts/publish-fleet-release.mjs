import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,createPrivateKey} from 'node:crypto';
import {readPublisherInput} from '../src/updates/release-publisher.mjs';
import {buildFleetReleasePublication,publishApprovedRelease} from '../src/updates/fleet-release-publication.mjs';
import {createWindowsProtectedUpgradeVerifier} from '../src/updates/windows-protected-upgrade-readback.mjs';
import {createLiveWindowsProtectedUpgradeReader,validateWindowsProtectedReadbackConfig,windowsProtectedReadbackScriptMaxBytes} from '../src/updates/windows-protected-upgrade-live.mjs';
import {cloudMcp} from './cloud-owner-client.mjs';
import {syncDirectory} from '../src/state-file-platform.mjs';

const fail=code=>{throw Object.assign(Error(code),{code});};
const usage='prepare --plan ABS --trust ABS --out ABS (--key-file ABS | --signing-key-dpapi ABS) [--owner-file ABS --readback-config ABS]; publish --envelope ABS --trust ABS --receipt ABS --owner-file ABS --hub-url HTTPS_ORIGIN';
async function json(file,{privateFile=false}={}){return JSON.parse((await readPublisherInput(file,65536,{privateFile})).toString('utf8'));}
async function decryptJson(file){
 if(process.platform!=='win32')fail('FLEET_PUBLISHER_WINDOWS_DPAPI_REQUIRED');
 const {windowsHelper}=await import('../src/platform/windows.mjs');
 return JSON.parse(await windowsHelper('secret',(await readPublisherInput(file,65536,{privateFile:true})).toString('utf8'),['-Action','unprotect']));
}
try{
 const [action,...args]=process.argv.slice(2),options={};
 while(args.length){const key=args.shift();if(!['--plan','--trust','--out','--key-file','--signing-key-dpapi','--envelope','--receipt','--owner-file','--readback-config','--hub-url'].includes(key)||!args.length||Object.hasOwn(options,key))fail('FLEET_PUBLISHER_USAGE');options[key]=args.shift();}
 const withReadback=Boolean(options['--owner-file']||options['--readback-config']);
 const wanted=action==='prepare'?['--plan','--trust','--out',options['--key-file']?'--key-file':'--signing-key-dpapi',...(withReadback?['--owner-file','--readback-config']:[])]:action==='publish'?['--envelope','--trust','--receipt','--owner-file','--hub-url']:[];
 if(!wanted.length||Object.keys(options).sort().join(',')!==wanted.sort().join(',')||wanted.filter(k=>k!=='--hub-url').some(k=>!path.isAbsolute(options[k]??'')))fail('FLEET_PUBLISHER_USAGE');
 const trust=await json(options['--trust']);
 if(action==='prepare'){
  const plan=await json(options['--plan']);
  let privateKey;
  if(options['--signing-key-dpapi']){
   const signing=await decryptJson(options['--signing-key-dpapi']);
   if(signing.schemaVersion!==1||signing.keyId!==trust.keyId||typeof signing.privateKey!=='string'||!signing.privateKey.startsWith('-----BEGIN PRIVATE KEY-----'))fail('FLEET_PUBLICATION_SIGNER_MISMATCH');
   privateKey=createPrivateKey(signing.privateKey);
  }else privateKey=createPrivateKey(await readPublisherInput(options['--key-file'],32768,{privateFile:true}));
  let verifyProtectedUpgrade=null;
  if(withReadback){
   const config=validateWindowsProtectedReadbackConfig(await json(options['--readback-config']));
   const artifact=plan.artifacts?.find(a=>a.platform==='win32'&&a.arch==='x64');
   if(!artifact||!plan.deviceIds?.includes(config.deviceId)||artifact.componentBaseline?.deviceId!==config.deviceId)fail('WINDOWS_PROTECTED_READBACK_CONFIG_INVALID');
   const script=await readPublisherInput(path.join(artifact.runtimeRoot,'scripts','read-windows-protected-upgrade.ps1'),windowsProtectedReadbackScriptMaxBytes);
   if(createHash('sha256').update(script).digest('hex')!==config.scriptSha256)fail('WINDOWS_PROTECTED_READBACK_SCRIPT_MISMATCH');
   const owner=/\.dpapi$/i.test(options['--owner-file'])?await decryptJson(options['--owner-file']):await json(options['--owner-file'],{privateFile:true});
   const token=owner.token??owner.owner;
   const origin=new URL(owner.url??trust.hubOrigin);
   if(typeof token!=='string'||token.length<24||createHash('sha256').update(token).digest('hex')!==trust.accountId||origin.origin!==trust.hubOrigin||origin.pathname!=='/'||origin.search||origin.hash||origin.username||origin.password)fail('FLEET_PUBLICATION_HUB_MISMATCH');
   const connection={url:origin.origin,token};
   const readInstalled=createLiveWindowsProtectedUpgradeReader({config,
    call:({deviceId,tool,args,requestId})=>cloudMcp('devices.call',{deviceId,tool,args,requestId},connection),
    receipt:({deviceId,requestId})=>cloudMcp('devices.receipt',{deviceId,requestId},connection)});
   verifyProtectedUpgrade=createWindowsProtectedUpgradeVerifier({readInstalled});
  }
  const result=await buildFleetReleasePublication(plan,{trust,keyId:trust.keyId,privateKey,verifyProtectedUpgrade});
  const output=await fs.open(options['--out'],'wx',0o600);try{await output.writeFile(JSON.stringify(result.envelope,null,2)+'\n');await output.sync();}finally{await output.close();}
  await syncDirectory(path.dirname(options['--out']));console.log(JSON.stringify(result.summary));
 }else{
  // Explicit paths only. Never discover owner credentials from a release or
  // print a secret-bearing provider/connection object on success or failure.
  const owner=/\.dpapi$/i.test(options['--owner-file'])?await decryptJson(options['--owner-file']):await json(options['--owner-file'],{privateFile:true});
  const token=owner.token??owner.owner;if(typeof token!=='string')fail('FLEET_PUBLICATION_OWNER_REQUIRED');
  console.log(JSON.stringify(await publishApprovedRelease({connection:{url:options['--hub-url'],token},envelope:await json(options['--envelope']),trust,receiptFile:options['--receipt']})));
 }
}catch(error){console.error(JSON.stringify({error:{code:/^[A-Z][A-Z0-9_]{0,95}$/.test(error.code??'')?error.code:'FLEET_PUBLISHER_FAILED'},...(error.effectOutcome==='unknown'?{requestId:error.requestId,releaseDigest:error.releaseDigest,effectOutcome:'unknown',retrySafe:false,instruction:'Resume publication with the same envelope and receipt. Do not increment the sequence to retry.'}:{}),usage}));process.exitCode=1;}
