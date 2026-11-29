#!/usr/bin/env node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadConfig} from '../src/config.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {buildMcpServer} from '../src/mcp-server.mjs';
import {serveStdio} from '@modelcontextprotocol/server/stdio';
import {connectCompanion,readConnection,connectionStatus,createCloudCompanion,companionTools} from '../src/companion/connection.mjs';
import {verifyCompanion} from '../src/companion/package.mjs';
import {installDevelopmentCompanion,rollbackDevelopmentCompanion,recoverDevelopmentInstallation,developmentInstallationStatus} from '../src/companion/install.mjs';
import {expandHome} from '../src/utils.mjs';
import {windowsProviders} from '../src/platform/windows.mjs';
import {loadInstalledHostConfig} from '../src/companion/bootstrap-config.mjs';
import {runInstalledCloudHost} from '../src/companion/installed-entry.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const help=`Personal Commands companion (development distribution)

  personal-commands connect <connection.pcdevice>  Pair using your setup file
  personal-commands remote [connection.pcdevice]   Run your paired computer
  personal-commands local                        Serve standalone local MCP over stdio
  personal-commands attach                       Attach to the running native HTTP MCP service
  personal-commands attach-config                Print local attach mcpServers JSON
  personal-commands client-config                Print local mcpServers JSON
  personal-commands status                       Read cached local status
  personal-commands doctor                       Check this package and state
  personal-commands install-local <package> <dir>  Stage/select a development package
  personal-commands install-status <dir>          Inspect managed version selection
  personal-commands rollback-local <dir>          Select the previous retained package
  personal-commands recover-install <dir>         Reconcile an interrupted selection

Remote runs in this window; closing it disconnects this computer. Local mode
uses the same runtime. Existing owner permissions, Stop and Private Human apply.
No command enables Full Control. GUI actions require macOS permissions.
Pairing uses the existing owner service; public account setup is not released.
Use one executor per computer. Local mode and the remote companion are
alternative foreground entry points; use the current authenticated service if
an executor is already running.
Managed development installs select the package for the next start. Provisioned
fleet installations receive approved releases automatically and activate at idle.
`;
const [action,...args]=process.argv.slice(2);
const dir=path.join(path.resolve(expandHome(process.env.AGENT_STATE_DIR??path.join(os.homedir(),'.komlan-agent'))),'devices/cloud');
const print=value=>console.log(JSON.stringify(value,null,2));
let close;
try{
 if(!action||action==='--help'||action==='help'){console.log(help);}
 else{
  const installActions=['install-local','install-status','rollback-local','recover-install'];
  const validArgs=installActions.includes(action)?args.length===(action==='install-local'?2:1):['connect','remote'].includes(action)?args.length<=1&&(action!=='connect'||Boolean(args[0])):args.length===0;
  if(!['connect','remote','local','attach','attach-config','client-config','status','doctor',...installActions].includes(action)||!validArgs)throw Object.assign(Error(),{code:'USAGE',usage:help});
  const packaged=await fs.access(path.join(root,'COMPANION.json')).then(()=>true,()=>false);
  const verification=packaged?await verifyCompanion(root):{distribution:'source',publisherAuthenticated:false};
  if(packaged)process.env.PATH=path.join(root,'runtime')+path.delimiter+(process.env.PATH??'');
  if(action==='install-local')print(await installDevelopmentCompanion({source:args[0],destination:args[1]}));
  else if(action==='install-status')print(await developmentInstallationStatus({destination:args[0]}));
  else if(action==='rollback-local')print(await rollbackDevelopmentCompanion({destination:args[0]}));
  else if(action==='recover-install')print(await recoverDevelopmentInstallation({destination:args[0]}));
  else if(action==='client-config')print({mcpServers:{'personal-commands':packaged?(process.platform==='win32'?{command:path.join(root,'runtime/node.exe'),args:[fileURLToPath(import.meta.url),'local']}:{command:path.join(root,'personal-commands'),args:['local']}):{command:process.execPath,args:[fileURLToPath(import.meta.url),'local']}}});
  else if(action==='attach'||action==='attach-config'){
   if(!['darwin','win32'].includes(process.platform))throw Object.assign(Error(),{code:'MCP_ATTACH_PLATFORM_UNAVAILABLE'});
   if(action==='attach-config')print({mcpServers:{'personal-commands':packaged?(process.platform==='win32'?{command:path.join(root,'runtime/node.exe'),args:[fileURLToPath(import.meta.url),'attach']}:{command:path.join(root,'personal-commands'),args:['attach']}):{command:process.execPath,args:[fileURLToPath(import.meta.url),'attach']}}});
   else{
    const {runLoopbackProxy}=await import('../scripts/mcp-loopback-proxy.mjs');
    if(process.platform==='win32'){
     const {windowsAttachStateDir,readWindowsAttachCredential,windowsAttachRequest}=await import('../src/companion/windows-local-attach.mjs');
     await runLoopbackProxy({endpoint:'http://127.0.0.1:8790/mcp',readToken:async()=>{const value=await readWindowsAttachCredential(windowsAttachStateDir());if(!value)throw Object.assign(Error(),{code:'LOCAL_ATTACH_NOT_PROVISIONED'});return value;},request:windowsAttachRequest});
    }else await runLoopbackProxy();
   }
  }
  else if(action==='doctor')print({package:verification,connection:await connectionStatus(dir),osPermissions:'not_probed',runtimeHealth:'not_probed',packageInstallsBackgroundService:false,existingBackgroundService:'not_probed'});
  else if(action==='status')print(await connectionStatus(dir));
  else{
   const config=await loadConfig();
   if(action==='local'){
    const bootstrap=await loadInstalledHostConfig(config);
    const monitor=bootstrap?await (await import('../src/companion/supervisor-bootstrap.mjs')).runSupervisorBootstrap({config,bootstrap,kind:'stdio'}):{handled:false};
    if(monitor.handled)process.exitCode=monitor.exitCode;
    else{
    const runtime=bootstrap?await (await import('../src/factory.mjs')).getRuntime():await new AgentRuntime(config,{capabilityProviders:config.platform==='win32'?windowsProviders(config):[]}).init();close=()=>runtime.close();serveStdio(()=>buildMcpServer(runtime));
    process.stdin.once('end',()=>{void close().finally(()=>process.exit(0));});
    for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{void close().finally(()=>process.exit(0));});
    }
   }else{
    if(args[0]){
     const descriptor=new AgentRuntime(config,{capabilityProviders:config.platform==='win32'?windowsProviders(config):[]});
     const paired=await connectCompanion({file:args[0],stateDir:dir,tools:companionTools(descriptor)});
     if(action==='connect'){print(paired);process.exitCode=0;}
    }
    if(action==='remote'){
     const bootstrap=await loadInstalledHostConfig(config,{readConnection:()=>readConnection(dir)});
     if(bootstrap){const monitor=await (await import('../src/companion/supervisor-bootstrap.mjs')).runSupervisorBootstrap({config,bootstrap,kind:'cloud'});if(monitor.handled)process.exitCode=monitor.exitCode;else{const result=await runInstalledCloudHost(config,bootstrap);process.exitCode=result.exitCode;}}
     else{const connection=await readConnection(dir),companion=await createCloudCompanion({config,connection,stateDir:dir});close=companion.close;
     for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{companion.worker.stop();void close().finally(()=>process.exit(0));});
     console.error('Personal Commands is running. Closing this window disconnects this computer.');
     try{await companion.worker.run();}finally{await close();close=null;}
     }
    }
   }
  }
 }
}catch(e){
 console.error(JSON.stringify({error:{code:e.code??'COMPANION_FAILED'},...(e.code==='ENOENT'&&['connect','remote'].includes(action)?{instruction:'No saved connection. Open your setup file with personal-commands connect <file>.'}:{}),...(e.code==='ENOENT'&&action==='install-local'?{instruction:'The package path does not exist. Choose an existing development companion package.'}:{}),...(e.code==='COMPANION_INSTALL_RECOVERY_REQUIRED'?{instruction:'Inspect install-status <directory>, then use recover-install <directory> to reconcile the actual selected package. Runtime state has not been restored or cleared.'}:{}),...(e.code==='DEVICE_AUTHORITY_BUSY'?{instruction:'Another executor or installer is already running. Let it finish or use its existing authenticated connection. This companion will not replace it.'}:{}),...(e.code==='PAIRING_OUTCOME_UNKNOWN'?{instruction:'Enrollment may have succeeded. Do not reuse the invitation blindly; reconcile the account-side device before pairing again.'}:{})}));
 if(e.usage)console.error(e.usage);process.exitCode=1;
}finally{if(process.exitCode&&close)await close();}
