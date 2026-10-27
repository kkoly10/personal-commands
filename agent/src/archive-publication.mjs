import fs from 'node:fs/promises';import path from 'node:path';
import {assertAllowedPath,assertNoProtectedDescendants} from './path-policy.mjs';
import {pathDigest,pathManifest} from './path-digest.mjs';import {createFilesystemTools} from './tools/filesystem.mjs';import {AgentError} from './errors.mjs';
import {pathIsWithin} from './platform/contracts.mjs';

// Capture input in private owned state, generate a disposable artifact, then
// reuse verified transactional copy/overlay publication. Existing output is
// never the extractor's working directory.
export async function publishArchive(config,args,kind,create,context={}){
 const source=await assertAllowedPath(args.source,config,{mustExist:true}),destination=await assertAllowedPath(args.destination,config,{mustExist:false});assertNoProtectedDescendants(source,config);assertNoProtectedDescendants(destination,config);
 if(source===destination||kind==='compress'&&pathIsWithin(destination,source))throw new AgentError('Archive destination cannot replace or be inside its input.','ARCHIVE_DESTINATION_INSIDE_SOURCE');
 const exists=await fs.lstat(destination).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e;});if(exists&&!args.overwrite)throw new AgentError('Archive destination exists; explicit overwrite is required.',(config.platform??process.platform)==='win32'?'DESTINATION_EXISTS':'TARGET_EXISTS');
 if(exists&&args.overwrite&&(context.effectiveConfig??config).mode!=='full')throw new AgentError('Replacing archive output requires Full mode.','FULL_MODE_REQUIRED');
 const state=path.join(config.stateDir,'archives');await fs.mkdir(state,{recursive:true,mode:0o700});const root=await fs.mkdtemp(path.join(state,'owned-'));
 try{
  const inputDir=path.join(root,'input');await fs.mkdir(inputDir);const captured=path.join(inputDir,path.basename(source)),artifact=path.join(root,kind==='compress'?'artifact.zip':'artifact');
  const before=await pathManifest(source);await fs.cp(source,captured,{recursive:true,force:false,errorOnExist:true,verbatimSymlinks:true,preserveTimestamps:true});
  if((await pathDigest(captured)).sha256!==before.sha256||(await pathDigest(source)).sha256!==before.sha256)throw new AgentError('Archive source changed during capture.','FILESYSTEM_SOURCE_CHANGED');
  await create(captured,artifact,root);
  const result=await createFilesystemTools(config,{internalSourceRoots:[root]}).copy({source:artifact,destination,overwrite:args.overwrite},context);
  // A file checksum is its bytes' SHA-256. A tree checksum additionally binds
  // names and entry kinds; publishing that as sourceSha256 made a verified
  // download appear to have different bytes after extraction.
  return {source,destination,[kind==='compress'?'compressed':'extracted']:true,verified:result.verified,...(before.entries['.'].type==='file'?{sourceSha256:before.entries['.'].sha256}:{}),sourceDigest:before.sha256,sourceDigestKind:'PATH_MANIFEST_SHA256',outputDigest:result.sha256,outputDigestKind:'PATH_MANIFEST_SHA256',files:result.files,bytes:result.bytes};
 }finally{await fs.rm(root,{recursive:true,force:true}).catch(()=>{});}
}
