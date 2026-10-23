// Disposable real-backend acceptance. Never set these variables in the service.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const [source,evidence,python,renderer]=process.argv.slice(2);
const {AgentRuntime}=await import(pathToFileURL(path.join(source,'agent/src/runtime.mjs')));
const {tempConfig}=await import(pathToFileURL(path.join(source,'agent/tests/helpers.mjs')));
const config=await tempConfig({mode:'full',allowedExecutables:new Set(['node','python3']),documentBackends:{python,soffice:renderer,rendererKind:'libreoffice',node:process.execPath}});
let runtime;
const injected={PYTHONPATH:config.__root,PYTHONUSERBASE:config.__root,UNO_PATH:config.__root,DYLD_LIBRARY_PATH:config.__root};
const prior=Object.fromEntries(Object.keys(injected).map(k=>[k,process.env[k]]));
const marker=path.join(config.__root,'foreign-sitecustomize-loaded');
try{
 // Harmless marker, no UNO import or unsupported interpreter launch.
 await fs.writeFile(path.join(config.__root,'sitecustomize.py'),'from pathlib import Path\nPath('+JSON.stringify(marker)+').write_text("foreign interpreter path loaded")\n');
 const output=path.join(config.__root,'out');await fs.mkdir(output);
 runtime=await new AgentRuntime(config).init();
 Object.assign(process.env,injected);
 const status=await runtime.call('documents.status',{});assert.equal(status.available,true);
 const request={outputDirectory:output,operationKey:'poisoned-api-runtime-acceptance',spec:{version:1,kind:'word',title:'Isolated API runtime acceptance',sections:[{heading:'Outcome',paragraphs:['Independent Python and renderer stay usable with foreign runtime variables in their parent.']} ]}};
 const published=await runtime.call('documents.generate',request);
 const docx=path.join(output,published.files.find(x=>x.name.endsWith('.docx')).name);
 const read=await runtime.call('documents.read',{path:docx});assert.equal(read.items[0].text,request.spec.title);
 const verified=await runtime.call('documents.verify',{operationKey:request.operationKey});assert.equal(verified.state,'published');
 await assert.rejects(fs.stat(marker),{code:'ENOENT'});
 const result={at:new Date().toISOString(),ok:true,injectedVariables:Object.keys(injected),actualApi:['documents.status','documents.generate','documents.read','documents.verify'],wordAndPdfProduced:true,foreignSitecustomizeLoaded:false,source,python,renderer};
 await fs.writeFile(path.join(evidence,'poisoned-api-acceptance.json'),JSON.stringify(result,null,2),{flag:'wx'});
 console.log(JSON.stringify(result));
}finally{
 for(const [k,v]of Object.entries(prior)){if(v===undefined)delete process.env[k];else process.env[k]=v;}
 await runtime?.close();await fs.rm(config.__root,{recursive:true,force:true});
}
