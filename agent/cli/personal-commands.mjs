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
import {expandHome} from '../src/utils.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const help=`Personal Commands companion (development distribution)

  personal-commands connect <connection.pcdevice>  Pair using your setup file
  personal-commands remote [connection.pcdevice]   Run your paired computer
  personal-commands local                        Serve local MCP over stdio
  personal-commands client-config                Print local mcpServers JSON
  personal-commands status                       Read cached local status
  personal-commands doctor                       Check this package and state

Remote runs in this window; closing it disconnects this computer. Local mode
uses the same runtime. Existing owner permissions, Stop and Private Human apply.
No command enables Full Control. GUI actions require macOS permissions.
Pairing uses the existing owner service; public account setup is not released.
Use one executor per computer. Local mode and the remote companion are
alternative foreground entry points; use the current authenticated service if
an executor is already running.
`;
const [action,...args]=process.argv.slice(2);
const dir=path.join(path.resolve(expandHome(process.env.AGENT_STATE_DIR??path.join(os.homedir(),'.komlan-agent'))),'devices/cloud');
const print=value=>console.log(JSON.stringify(value,null,2));
let close;
try{
 if(!action||action==='--help'||action==='help'){console.log(help);}
 else{
  if(!['connect','remote','local','client-config','status','doctor'].includes(action)||args.length>(['connect','remote'].includes(action)?1:0)||action==='connect'&&!args[0])throw Object.assign(Error(),{code:'USAGE',usage:help});
  const packaged=await fs.access(path.join(root,'COMPANION.json')).then(()=>true,()=>false);
  const verification=packaged?await verifyCompanion(root):{distribution:'source',publisherAuthenticated:false};
  if(packaged)process.env.PATH=path.join(root,'runtime')+path.delimiter+(process.env.PATH??'');
  if(action==='client-config')print({mcpServers:{'personal-commands':packaged?{command:path.join(root,'personal-commands'),args:['local']}:{command:process.execPath,args:[fileURLToPath(import.meta.url),'local']}}});
  else if(action==='doctor')print({package:verification,connection:await connectionStatus(dir),osPermissions:'not_probed',runtimeHealth:'not_probed',packageInstallsBackgroundService:false,existingBackgroundService:'not_probed'});
  else if(action==='status')print(await connectionStatus(dir));
  else{
   const config=await loadConfig();
   if(action==='local'){
    const runtime=await new AgentRuntime(config).init();close=()=>runtime.close();serveStdio(()=>buildMcpServer(runtime));
    process.stdin.once('end',()=>{void close().finally(()=>process.exit(0));});
    for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{void close().finally(()=>process.exit(0));});
   }else{
    if(args[0]){
     const descriptor=new AgentRuntime(config);
     const paired=await connectCompanion({file:args[0],stateDir:dir,tools:companionTools(descriptor)});
     if(action==='connect'){print(paired);process.exitCode=0;}
    }
    if(action==='remote'){
     const connection=await readConnection(dir),companion=await createCloudCompanion({config,connection,stateDir:dir});close=companion.close;
     for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{companion.worker.stop();void close().finally(()=>process.exit(0));});
     console.error('Personal Commands is running. Closing this window disconnects this computer.');
     try{await companion.worker.run();}finally{await close();close=null;}
    }
   }
  }
 }
}catch(e){
 console.error(JSON.stringify({error:{code:e.code??'COMPANION_FAILED'},...(e.code==='ENOENT'?{instruction:'No saved connection. Open your setup file with personal-commands connect <file>.'}:{}),...(e.code==='DEVICE_AUTHORITY_BUSY'?{instruction:'Another executor is already running. Use its existing authenticated connection. This companion will not replace it.'}:{}),...(e.code==='PAIRING_OUTCOME_UNKNOWN'?{instruction:'Enrollment may have succeeded. Do not reuse the invitation blindly; reconcile the account-side device before pairing again.'}:{})}));
 if(e.usage)console.error(e.usage);process.exitCode=1;
}finally{if(process.exitCode&&close)await close();}
