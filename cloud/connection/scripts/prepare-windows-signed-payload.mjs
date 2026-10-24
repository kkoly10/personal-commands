import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {inventory,sha256} from '../../../agent/src/installation/release-kit.mjs';
import {verifyCompanion} from '../../../agent/src/companion/package.mjs';
import {readSigningConfig,signOrVerify} from './windows-signing.mjs';
const fail=code=>{throw Object.assign(Error(code),{code});};
export function signingTargets(files){
 return files.filter(f=>f.kind==='file'&&/\.(exe|dll|ps1|psm1|psd1)$/i.test(f.path)).map(f=>({path:f.path,vendorArtifact:f.path==='runtime/node.exe'}));
}
export async function verifyPayloadSignatures(payload,configFile){
 const verified=await verifyCompanion(payload),config=await readSigningConfig(configFile),files=await inventory(payload),receipts=[];
 for(const item of signingTargets(files))receipts.push({path:item.path,...await signOrVerify(path.join(payload,item.path),{configFile,expectedSubject:config.expectedSubject,verifyOnly:true,vendorArtifact:item.vendorArtifact})});
 if(!receipts.some(r=>r.path==='bin/windows/DesktopAgent.exe')||!receipts.some(r=>r.path==='runtime/node.exe'))fail('SIGNING_PAYLOAD_INCOMPLETE');
 return {verified,receipts};
}
export async function prepareSignedPayload({payload,output,configFile}){
 if(process.platform!=='win32')fail('SIGNING_WINDOWS_HOST_REQUIRED');
 const original=await verifyCompanion(payload),config=await readSigningConfig(configFile);
 const meta=JSON.parse(await fs.readFile(path.join(payload,'COMPANION.json'),'utf8'));
 if(meta.platform!=='win32'||meta.windowsService!==true||meta.sourceDirty!==false)fail('CLEAN_WINDOWS_SERVICE_PACKAGE_REQUIRED');
 if(!path.isAbsolute(output))fail('SIGNING_ABSOLUTE_PATH_REQUIRED');
 const relative=path.relative(await fs.realpath(payload),path.resolve(output));
 if(relative===''||!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep))fail('SIGNING_OUTPUT_INSIDE_PAYLOAD');
 // Exclusive ownership before copy; originals and live installations are untouched.
 await fs.mkdir(output);
 const stage=path.join(output,'payload');
 await fs.cp(payload,stage,{recursive:true,errorOnExist:true,force:false,verbatimSymlinks:true});
 const copied=await verifyCompanion(stage);if(copied.treeDigest!==original.treeDigest)fail('SIGNING_COPY_CHANGED');
 const receipts=[];
 for(const item of signingTargets(await inventory(stage)))receipts.push({path:item.path,...await signOrVerify(path.join(stage,item.path),{configFile,expectedSubject:config.expectedSubject,verifyOnly:item.vendorArtifact,vendorArtifact:item.vendorArtifact})});
 const native=spawnSync(path.join(stage,'runtime/node.exe'),[path.join(stage,'scripts/preflight-windows-native.mjs'),'--record-manifest'],{encoding:'utf8',windowsHide:true,timeout:60000});
 if(native.error||native.status!==0)fail('SIGNED_NATIVE_PREFLIGHT_FAILED');
 const files=await inventory(stage);
 await fs.writeFile(path.join(stage,'RELEASE.json'),JSON.stringify({schemaVersion:1,sourceCommit:original.sourceCommit,createdAt:new Date().toISOString(),treeDigest:sha256(JSON.stringify(files)),files})+'\n');
 const final=await verifyPayloadSignatures(stage,configFile);
 if((await verifyCompanion(payload)).treeDigest!==original.treeDigest)fail('SIGNING_ORIGINAL_CHANGED');
 const report={schemaVersion:1,sourceCommit:original.sourceCommit,originalTreeDigest:original.treeDigest,signedTreeDigest:final.verified.treeDigest,nativePreflight:JSON.parse(native.stdout),receipts:final.receipts};
 await fs.writeFile(path.join(output,'payload-signatures.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 return {payload:stage,report};
}
