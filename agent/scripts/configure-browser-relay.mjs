import fs from 'node:fs/promises';
import path from 'node:path';
import {atomicPrivateWrite} from '../src/installation/release-kit.mjs';
import {relayConfigName,validateBrowserRelayUrl} from '../src/browser/media-config.mjs';

try{
  const args=process.argv.slice(2);
  if(args.length!==4||args[0]!=='--state-dir'||args[2]!=='--url'||!path.isAbsolute(args[1]))throw Error();
  const stat=await fs.lstat(args[1]);if(!stat.isDirectory()||stat.isSymbolicLink())throw Error();
  const stateDir=await fs.realpath(args[1]),url=validateBrowserRelayUrl(args[3]);
  await atomicPrivateWrite(path.join(stateDir,relayConfigName),JSON.stringify({schemaVersion:1,url})+'\n');
  console.log(JSON.stringify({ok:true,relayConfigured:true,restartRequired:true,permissionsChanged:false}));
}catch(e){console.error(JSON.stringify({ok:false,code:e.code??'BROWSER_RELAY_CONFIGURATION_INVALID'}));process.exitCode=1;}
