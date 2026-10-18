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
  secret=randomBytes(32).toString('base64url');
  // Secret enters Security.framework through stdin, never process arguments,
  // a config file or console output. A macOS permission dialog stays human.
  const source=`import Foundation\nimport Security\nlet data=FileHandle.standardInput.readDataToEndOfFile()\nlet q:[String:Any]=[kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:CommandLine.arguments[1],kSecAttrAccount as String:CommandLine.arguments[2],kSecValueData as String:data,kSecAttrAccessible as String:kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]\nlet s=SecItemAdd(q as CFDictionary,nil)\nexit(s == errSecSuccess ? 0 : 1)`;
  try{execFileSync('/usr/bin/swift',['-e',source,service,account],{input:secret,stdio:['pipe','pipe','pipe'],timeout:30000});}catch{throw Error('Keychain enrollment failed. Resolve any macOS prompt locally; no credential was printed.');}
 }
 registry.enroll({clientId,kind:'ai',digest:tokenDigest(secret)});console.log(JSON.stringify({clientId,kind:'ai',keychainService:service,enrolled:true}));
}else throw Error('Usage: node scripts/clients.mjs list | enroll-ai CLIENT_ID | revoke CLIENT_ID. Human enrollment is only in the local Control UI.');
