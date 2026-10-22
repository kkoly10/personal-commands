import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {atomicPrivateWrite} from '../src/installation/release-kit.mjs';
import {assertDocumentPython,isolatedPythonArguments,documentEnvironment} from '../src/documents/isolated-runtime.mjs';
const [stateDir,python,renderer,rendererKind='libreoffice']=process.argv.slice(2);
try{
 for(const p of [stateDir,python,renderer])if(!p||!path.isAbsolute(p))throw Error('ABSOLUTE_BACKEND_PATH_REQUIRED');
 if(!['libreoffice','microsoft'].includes(rendererKind))throw Error('RENDERER_KIND_INVALID');
 await assertDocumentPython(python);
 for(const p of [python,renderer])if(!(await fs.stat(p)).isFile())throw Error('BACKEND_FILE_REQUIRED');
 const probe=spawnSync(python,isolatedPythonArguments(['-c','import docx,openpyxl,pypdf,pdfplumber,lxml;print("PC_DOCUMENT_DEPENDENCIES_OK")']),{encoding:'utf8',timeout:10000,env:documentEnvironment()});
 if(probe.status!==0||!probe.stdout.includes('PC_DOCUMENT_DEPENDENCIES_OK'))throw Error('DOCUMENT_DEPENDENCIES_UNAVAILABLE');
 await fs.mkdir(stateDir,{recursive:true,mode:0o700});
 if(await fs.realpath(stateDir)!==stateDir)throw Error('DOCUMENT_STATE_SCOPE');
 const file=path.join(stateDir,'document-backends.json');
 const prior=await fs.readFile(file,'utf8').catch(e=>{if(e.code==='ENOENT')return null;throw e;});
 const value={version:1,python,renderer,rendererKind};
 if(prior!==null&&JSON.stringify(JSON.parse(prior))!==JSON.stringify(value))throw Error('DOCUMENT_BACKEND_CONFIG_EXISTS');
 if(prior===null)await atomicPrivateWrite(file,JSON.stringify(value,null,2)+'\n');
 console.log(JSON.stringify({ok:true,rendererKind,configured:true,existingSelectionPreserved:prior!==null,permissionsChanged:false}));
}catch(e){console.error(JSON.stringify({ok:false,code:e.code??e.message}));process.exitCode=1;}
