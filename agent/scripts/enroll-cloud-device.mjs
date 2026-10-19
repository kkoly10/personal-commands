import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {hubRequest} from '../src/devices/transport.mjs';import {windowsHelper,windowsProviders} from '../src/platform/windows.mjs';import {windowsOwnerEnvironment} from '../src/platform/windows-profile.mjs';import {loadConfig} from '../src/config.mjs';import {AgentRuntime} from '../src/runtime.mjs';import extraCatalog from '../protocol/device-extra-tools.json' with {type:'json'};
if(process.platform!=='win32')throw Error('WINDOWS_REQUIRED');
const file=process.argv[2];if(!file)throw Error('Choose a Personal Commands connection file.');const invitation=JSON.parse(await fs.readFile(file,'utf8')),url=new URL(invitation.url);if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Error('INVALID_CONNECTION_URL');
const dir=path.join(os.homedir(),'.personal-commands-device');await fs.mkdir(dir,{recursive:true});const target=path.join(dir,'cloud-connection.dpapi');
const existing=await fs.readFile(target,'utf8').catch(e=>{if(e.code==='ENOENT')return null;throw e;});
if(existing){const connection=JSON.parse(await windowsHelper('secret',existing,['-Action','unprotect']));if(new URL(connection.url).origin!==url.origin)throw Error('This computer is already connected to another Personal Commands service.');console.log(JSON.stringify({alreadyConnected:true,deviceId:connection.deviceId}));}
else{
 Object.assign(process.env,windowsOwnerEnvironment(path.join(dir,'runtime')));const config=await loadConfig(),runtime=new AgentRuntime(config,{capabilityProviders:windowsProviders(config)});const tools=[...runtime.listTools().filter(t=>t.availability.supported),...extraCatalog],capabilities=tools.map(t=>t.name);
 const enrolled=await hubRequest({url:invitation.url,token:'pairing'},'/enroll',{body:{invitation:invitation.invitation,hostname:os.hostname(),platform:process.platform,capabilities,tools}});
 const cipher=await windowsHelper('secret',JSON.stringify({url:invitation.url,...enrolled}),['-Action','protect']);await fs.writeFile(target,cipher,{flag:'wx'});console.log(JSON.stringify({enrolled:true,deviceId:enrolled.deviceId,capabilities:capabilities.length}));
}
await fs.unlink(file);
