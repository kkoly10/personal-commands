import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
export function nativeBundleReady(root=fileURLToPath(new URL('../../bin/windows/',import.meta.url))){
 try{const manifest=JSON.parse(fs.readFileSync(path.join(root,'NATIVE-FEATURES.json'),'utf8'));if(manifest.schemaVersion!==1||manifest.profile!=='extended')return false;for(const name of ['DesktopAgent.exe','ProcessHost.exe','UtilityAgent.exe']){const expected=manifest.sha256?.[name];if(typeof expected!=='string'||createHash('sha256').update(fs.readFileSync(path.join(root,name))).digest('hex')!==expected)return false;}return true;}catch{return false;}
}
