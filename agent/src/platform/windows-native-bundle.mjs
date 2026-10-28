import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
export function nativeBundleMetadata(root=fileURLToPath(new URL('../../bin/windows/',import.meta.url))){
 try{const manifest=JSON.parse(fs.readFileSync(path.join(root,'NATIVE-FEATURES.json'),'utf8'));if(manifest.schemaVersion!==1||manifest.profile!=='extended')return null;for(const name of ['DesktopAgent.exe','ProcessHost.exe','UtilityAgent.exe','MeshKvmHost.exe']){const expected=manifest.sha256?.[name];if(typeof expected!=='string'||createHash('sha256').update(fs.readFileSync(path.join(root,name))).digest('hex')!==expected)return null;}return manifest;}catch{return null;}
}
export function nativeBundleReady(root){return nativeBundleMetadata(root)!==null;}
