import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {publicEncrypt,randomBytes,createCipheriv} from 'node:crypto';
import {hubRequest} from '../src/devices/transport.mjs';
const [label,url,output,publicKeyFile]=process.argv.slice(2);
if(!label||!url||!output)throw Error('Usage: node scripts/invite-device.mjs "Windows PC" https://hub-host:8791 output.pcdevice [recipient-public.pem]');
const c=JSON.parse(await fs.readFile(path.join(os.homedir(),'.komlan-agent','devices','gateway.json'),'utf8'));
const invite=await hubRequest(c,'/admin/invite',{body:{label,platform:'win32',ttlMs:300000}});
const bundle=JSON.stringify({url,ca:c.ca,servername:c.servername,...invite});
let contents=bundle;
if(publicKeyFile){
 const key=randomBytes(32),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv),data=Buffer.concat([cipher.update(bundle),cipher.final()]);
 contents=JSON.stringify({version:1,key:publicEncrypt(await fs.readFile(publicKeyFile),key).toString('base64'),iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')});
}
await fs.writeFile(output,contents,{mode:0o600,flag:'wx'});console.log(JSON.stringify({created:true,path:output,expiresAt:invite.expiresAt,encrypted:!!publicKeyFile}));
