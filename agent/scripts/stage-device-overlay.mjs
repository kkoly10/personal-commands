// Preserve the exact installed Mac executor and native permissions. This is an
// explicitly recorded composition, not a claim that an older checkout contains
// every change in the currently installed release.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {inventory,sha256,atomicPrivateWrite,verifyRelease,currentManagedInstallRoot,fail} from '../src/installation/release-kit.mjs';
if(process.platform!=='darwin')fail('MACOS_REQUIRED');
const source=fileURLToPath(new URL('../',import.meta.url)),repo=path.dirname(source);
const git=args=>execFileSync('git',args,{cwd:repo,encoding:'utf8'}).trim();
if(git(['status','--porcelain']))fail('SOURCE_CHECKPOINT_REQUIRED');
const commit=git(['rev-parse','HEAD']),home=os.homedir(),base=path.join(home,'Library/Application Support/PersonalCommandsReleases');
const plist=path.join(home,'Library/LaunchAgents/com.komlan.computer-agent.plist'),original=await fs.readFile(plist);
const previous=currentManagedInstallRoot(original.toString('utf8'),base,path.join(home,'Library/Application Support/KomlanComputerAgent'));
const originalRelease=await verifyRelease(previous);
const release=path.join(base,'releases',commit);if(await fs.stat(release).catch(()=>null))fail('RELEASE_ALREADY_STAGED');
await fs.cp(previous,release,{recursive:true,errorOnExist:true,force:false,verbatimSymlinks:true});
await fs.cp(path.join(source,'src/devices'),path.join(release,'src/devices'),{recursive:true,force:true});
await fs.copyFile(path.join(source,'protocol/device-extra-tools.json'),path.join(release,'protocol/device-extra-tools.json'));
const httpFile=path.join(release,'apps/mcp-http/src/index.mjs');let http=await fs.readFile(httpFile,'utf8');
if(!http.includes('startRuntimeCloudWorker')){
 if((http.match(/const runtime = await getRuntime\(\);/g)??[]).length!==1)fail('HTTP_STARTUP_OVERLAY_TARGET_CHANGED');
 http="import {startRuntimeCloudWorker} from '../../../src/devices/runtime-worker.mjs';\n"+http.replace('const runtime = await getRuntime();','const runtime = await getRuntime();\nvoid startRuntimeCloudWorker(runtime);');
 await fs.writeFile(httpFile,http);
}
const mcpFile=path.join(release,'src/mcp-server.mjs');let mcp=await fs.readFile(mcpFile,'utf8');
if(!mcp.includes('registerDeviceTools')){
if((mcp.match(/  return server;/g)??[]).length!==1)fail('MCP_OVERLAY_TARGET_CHANGED');
mcp="import {registerDeviceTools} from './devices/mcp.mjs';\n"+mcp.replace('  return server;','  registerDeviceTools(server,runtime,client,resultContent);\n  return server;');
await fs.writeFile(mcpFile,mcp);
}
await atomicPrivateWrite(path.join(release,'DEVICE-OVERLAY.json'),JSON.stringify({schemaVersion:1,baseInstalledSource:originalRelease.sourceCommit,baseTreeDigest:originalRelease.treeDigest,overlaySource:commit,changed:['apps/mcp-http/src/index.mjs','src/mcp-server.mjs','src/devices/','protocol/device-extra-tools.json'],executorPreserved:true,at:new Date().toISOString()},null,2));
const files=await inventory(release);
await atomicPrivateWrite(path.join(release,'RELEASE.json'),JSON.stringify({schemaVersion:1,sourceCommit:commit,createdAt:new Date().toISOString(),treeDigest:sha256(JSON.stringify(files)),files},null,2));
await verifyRelease(release);
const originalConfig=await fs.readFile(path.join(previous,'.env'));
const plan={schemaVersion:1,sourceCommit:commit,releaseRoot:release,originalInstallRoot:previous,originalPlistSha256:sha256(original),originalConfigSha256:sha256(originalConfig),preparedAt:new Date().toISOString(),phase:'staged',localConsentRequired:true};
await atomicPrivateWrite(path.join(base,'rollouts',commit+'.plan.json'),JSON.stringify(plan,null,2));
console.log(JSON.stringify({staged:true,releaseRoot:release,baseInstalledSource:originalRelease.sourceCommit,overlaySource:commit,serviceChanged:false}));
