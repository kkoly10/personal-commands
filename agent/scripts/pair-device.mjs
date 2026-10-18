import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {privateDecrypt,createDecipheriv} from 'node:crypto';
import {hubRequest} from '../src/devices/transport.mjs';
import {windowsHelper,windowsProviders} from '../src/platform/windows.mjs';
import {loadConfig} from '../src/config.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
if(process.platform!=='win32')throw Error('Use this enrollment command on Windows.');
const file=process.argv[2];if(!file)throw Error('Usage: node scripts/pair-device.mjs invitation.pcdevice');
let invitation=JSON.parse(await fs.readFile(file,'utf8'));
const dir=process.env.PC_DEVICE_STATE??path.join(os.homedir(),'.personal-commands-device');
await fs.mkdir(dir,{recursive:true});
if(invitation.version===1&&invitation.key){
 const privateKey=await windowsHelper('secret',await fs.readFile(path.join(dir,'pairing-key.dpapi'),'utf8'),['-Action','unprotect']);
 const key=privateDecrypt(privateKey,Buffer.from(invitation.key,'base64'));
 const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(invitation.iv,'base64'));decipher.setAuthTag(Buffer.from(invitation.tag,'base64'));
 invitation=JSON.parse(Buffer.concat([decipher.update(Buffer.from(invitation.data,'base64')),decipher.final()]).toString('utf8'));
}
try{await fs.access(path.join(dir,'connection.dpapi'));throw Error('Already paired. Unpair the existing device before pairing again.');}catch(e){if(e.code!=='ENOENT')throw e;}
process.env.AGENT_STATE_DIR=path.join(dir,'runtime');const config=await loadConfig();
const runtime=new AgentRuntime(config,{capabilityProviders:windowsProviders(config)});
const capabilities=runtime.listTools().filter(t=>t.availability.supported).map(t=>t.name);
const enrollment=await hubRequest(invitation,'/enroll',{token:'pairing',body:{invitation:invitation.invitation,hostname:os.hostname(),platform:process.platform,capabilities}});
const connection={url:invitation.url,ca:invitation.ca,servername:invitation.servername,...enrollment};
const sealed=await windowsHelper('secret',JSON.stringify(connection),['-Action','protect']);
await fs.writeFile(path.join(dir,'connection.dpapi'),sealed,{flag:'wx'});
await fs.unlink(file);await fs.unlink(path.join(dir,'pairing-key.dpapi')).catch(()=>{});console.log(JSON.stringify({paired:true,deviceId:enrollment.deviceId,hostname:os.hostname(),credentialStorage:'Windows DPAPI CurrentUser'}));
