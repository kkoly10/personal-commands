import os from 'node:os';
import {randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {loadDotEnv} from '../src/env.mjs';
import {loadConfig} from '../src/config.mjs';
import {ClientRegistry,tokenDigest} from '../src/client-registry.mjs';
import {keychainToken} from '../src/mcp-auth.mjs';
loadDotEnv();const config=await loadConfig();const registry=new ClientRegistry(config).init();
const [command,clientId]=process.argv.slice(2);
if(command==='list')console.log(JSON.stringify({clients:registry.read().clients.map(({clientId,kind,generation,revoked})=>({clientId,kind,generation,revoked}))},null,2));
else if(command==='revoke'&&clientId){registry.revoke(clientId);console.log(JSON.stringify({clientId,revoked:true}));}
else if(command==='enroll-ai'&&/^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,79}$/.test(clientId??'')&&!['legacy-mcp','local-human'].includes(clientId)){
 if(process.platform!=='darwin')throw Error('Client credential enrollment requires macOS Keychain.');
 const service='com.personalcommands.client.'+clientId,account=os.userInfo().username;
 let secret;try{secret=keychainToken(service,account);}catch{
  secret='pc_'+randomBytes(32).toString('base64url');
  // security's interactive parser receives the command on stdin. The secret
  // never appears in OS process arguments, shell text, a file or our output.
  // Having the same signed system tool create and read the item avoids an
  // unnecessary cross-application Keychain access prompt.
  if(!/^[A-Za-z0-9._-]+$/.test(account))throw Error('Unsupported local account name.');
  try{execFileSync('/usr/bin/security',['-i'],{input:'add-generic-password -s '+service+' -a '+account+' -w '+secret+' -T /usr/bin/security\n',stdio:['pipe','pipe','pipe'],timeout:15000});if(keychainToken(service,account)!==secret)throw Error();}catch{throw Error('Keychain enrollment could not be verified. Resolve any macOS prompt locally; no credential was printed.');}
 }
 registry.enroll({clientId,kind:'ai',digest:tokenDigest(secret)});console.log(JSON.stringify({clientId,kind:'ai',keychainService:service,enrolled:true}));
}else throw Error('Usage: node scripts/clients.mjs list | enroll-ai CLIENT_ID | revoke CLIENT_ID. Human enrollment is only in the local Control UI.');
