import {fileURLToPath} from 'node:url';
import fs from 'node:fs/promises';
import path from 'node:path';
import {verifyCompanion} from '../src/companion/package.mjs';
import {preflightWindowsNative} from './preflight-windows-native.mjs';
try{
 const root=fileURLToPath(new URL('../',import.meta.url));
 const checked=await verifyCompanion(root),meta=JSON.parse(await fs.readFile(path.join(root,'COMPANION.json'),'utf8'));
 if(process.platform!=='win32'||meta.windowsService!==true)throw Object.assign(Error(),{code:'WINDOWS_SERVICE_BUNDLE_REQUIRED'});
 await preflightWindowsNative(root);
 console.log(JSON.stringify({ok:true,...checked}));
}catch(e){console.error(JSON.stringify({ok:false,code:e.code??'WINDOWS_SERVICE_VERIFY_FAILED'}));process.exitCode=1;}
