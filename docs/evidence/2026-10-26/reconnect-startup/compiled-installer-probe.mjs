// Owned compiled-installer acceptance. No live enrollment, task or owner controls.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const [installer,expectedSha256,expectedSource,expectedTree,evidence]=process.argv.slice(2);
assert.equal(process.platform,'win32');
assert.match(expectedSha256,/^[a-f0-9]{64}$/);
assert.match(expectedSource,/^[a-f0-9]{40}$/);
assert.match(expectedTree,/^[a-f0-9]{64}$/);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
assert.equal(sha(await fs.readFile(installer)),expectedSha256);
const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-compiled-nsis-owned-'));
const state=path.join(root,'synthetic-state'),destination=path.join(root,'café setup 🧪');
const logs=[];
let result;
try {
 await fs.mkdir(path.join(state,'runtime'),{recursive:true});
 const controls={'runtime/KILL_SWITCH':'synthetic owned stop','runtime/PRIVATE_HUMAN':'synthetic owned privacy','CONNECTION_PAUSED':'synthetic disconnected','runtime/full-control.json':JSON.stringify({version:1,mode:'full',confirmedOnDevice:true,noticeVersion:1,updatedAt:new Date().toISOString()})};
 for(const [name,text]of Object.entries(controls))await fs.writeFile(path.join(state,name),text);
 const args=['/S','/STAGEONLY','/D='+destination];
 const env={...process.env,PC_DEVICE_STATE:state};
 // NSIS requires /D to be the unquoted final command-line remainder, even for spaces.
 assert(!destination.includes('"'));
 const first=spawnSync(installer,args,{encoding:'utf8',windowsHide:true,windowsVerbatimArguments:true,env,timeout:180000,maxBuffer:1048576});
 logs.push({step:'compiled-stage',exit:first.status,error:first.error?.code,stdout:first.stdout,stderr:first.stderr});
 assert.equal(first.status,0,JSON.stringify(logs));
 const installed=path.join(destination,'agent');
 const verify=()=>spawnSync(path.join(installed,'runtime/node.exe'),[path.join(installed,'scripts/verify-windows-service.mjs')],{cwd:installed,encoding:'utf8',windowsHide:true,env,timeout:30000});
 assert.equal(await fs.stat(path.join(installed,'runtime/node.exe')).then(()=>true,()=>false),true,'compiled installer must stage into the exact owned directory');
 const read=verify();logs.push({step:'independent-installed-readback',exit:read.status,error:read.error?.code,stdout:read.stdout,stderr:read.stderr});
 assert.equal(read.status,0,JSON.stringify(logs));const verified=JSON.parse(read.stdout.trim());
 assert.equal(verified.sourceCommit,expectedSource);assert.equal(verified.treeDigest,expectedTree);
 assert.equal(await fs.stat(path.join(destination,'Uninstall.exe')).then(()=>true,()=>false),false);
 assert.equal(await fs.stat(path.join(state,'installation.json')).then(()=>true,()=>false),false);
 for(const [name,text]of Object.entries(controls))assert.equal(await fs.readFile(path.join(state,name),'utf8'),text);
 const collision=spawnSync(installer,args,{encoding:'utf8',windowsHide:true,windowsVerbatimArguments:true,env,timeout:180000,maxBuffer:1048576});
 logs.push({step:'existing-destination-refusal',exit:collision.status,error:collision.error?.code,stdout:collision.stdout,stderr:collision.stderr});
 assert.equal(collision.status,1,'existing verified candidate must be refused without replacement');
 const unchanged=verify();assert.equal(unchanged.status,0);assert.equal(JSON.parse(unchanged.stdout.trim()).treeDigest,expectedTree);
 for(const [name,text]of Object.entries(controls))assert.equal(await fs.readFile(path.join(state,name),'utf8'),text);
 result={ok:true,installerSha256:expectedSha256,sourceCommit:expectedSource,treeDigest:expectedTree,actualCompiledExecutable:true,nativeInstalledReadback:true,collisionRefused:true,syntheticControlsPreserved:true,liveInstallationChanged:false,root,logs};
} catch(error) {
 result={ok:false,error:{name:error.name,message:error.message,code:error.code},root,logs};process.exitCode=1;
} finally {
 await fs.rm(root,{recursive:true,force:true,maxRetries:15,retryDelay:150});
 assert.equal(await fs.stat(root).then(()=>true,()=>false),false);
 result={...result,ownedCleanupVerified:true};
 await fs.writeFile(evidence,JSON.stringify(result,null,2),{flag:'wx'});
 console.log(JSON.stringify(result));
}
