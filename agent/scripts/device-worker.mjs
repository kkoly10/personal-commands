import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {loadConfig} from '../src/config.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {windowsHelper,windowsProviders} from '../src/platform/windows.mjs';
import {DeviceWorker,terminalWorkerExitCode} from '../src/devices/worker.mjs';
const dir=process.env.PC_DEVICE_STATE??path.join(os.homedir(),'.personal-commands-device');
const sealed=await fs.readFile(path.join(dir,'connection.dpapi'),'utf8');
const connection=JSON.parse(await windowsHelper('secret',sealed,['-Action','unprotect']));
process.env.AGENT_STATE_DIR=path.join(dir,'runtime');
process.env.ACCESS_SCOPE='home';process.env.AGENT_MODE='developer';process.env.ENABLE_SCREEN_CAPTURE='true';
process.env.MAX_READ_BYTES='8388608';
const config=await loadConfig();config.deviceConnectionStateDir=dir;config.protectedRoots.push(dir,fileURLToPath(new URL('../',import.meta.url)));
const runtime=await new AgentRuntime(config,{capabilityProviders:windowsProviders(config)}).init();
const worker=new DeviceWorker({config:connection,runtime,stateDir:dir});
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{worker.stop();runtime.close().finally(()=>process.exit(0));});
try{await worker.run();process.exitCode=terminalWorkerExitCode(worker.terminalReason);}finally{await runtime.close();}
