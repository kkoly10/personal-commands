import fs from 'node:fs/promises';
import path from 'node:path';
import {assertDocumentPython} from './isolated-runtime.mjs';

// Local installer configuration, outside versioned releases and document input.
// No commands/arguments are accepted from documents or remote requests.
export async function documentBackends(stateDir,agentRoot,env=process.env){
 let local={};
 try{
  const file=path.join(stateDir,'document-backends.json'),st=await fs.lstat(file);
  if(!st.isFile()||st.isSymbolicLink()||st.size>8192)throw Error();
  local=JSON.parse(await fs.readFile(file,'utf8'));
  if(local.version!==1||Object.keys(local).some(k=>!['version','python','renderer','rendererKind'].includes(k))||
   !path.isAbsolute(local.python)||!path.isAbsolute(local.renderer)||!['libreoffice','microsoft'].includes(local.rendererKind))throw Error();
 }catch(e){if(e.code!=='ENOENT')return {configurationError:'DOCUMENT_BACKEND_CONFIG_INVALID'};}
 const python=env.PC_DOCUMENT_PYTHON??local.python??'python3';
 try{await assertDocumentPython(python,{env});}catch(e){return {configurationError:e.code??'DOCUMENT_PYTHON_INVALID'};}
 return {python,soffice:env.PC_DOCUMENT_RENDERER??local.renderer??'soffice',
  rendererKind:env.PC_DOCUMENT_RENDERER_KIND??local.rendererKind??'libreoffice',workspace:env.PC_DOCUMENT_MODULE_ROOT??agentRoot,node:process.execPath};
}
