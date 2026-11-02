// Codecs perform document work; the existing DurableFlow owns orchestration.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {renderDocument} from './render.mjs';
import {assertDocumentPython,isolatedPythonArguments,documentEnvironment,initializeDocumentWorkerNativePaths} from '../isolated-runtime.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const [file,expected,settings,fault='none',nativeConfiguration='null']=process.argv.slice(2);
initializeDocumentWorkerNativePaths(nativeConfiguration);
const raw=await fs.readFile(file);
if(hash(raw)!==expected)throw Error('OFFICE_INPUT_CHANGED');
const c=JSON.parse(raw),options=JSON.parse(settings),out=c.outputRoot,codec=fileURLToPath(new URL('./office-codec.py',import.meta.url));
await assertDocumentPython(options.python);
if(await fs.realpath(out)!==out||await fs.realpath(c.stageRoot)!==c.stageRoot||c.path!==path.join(out,'office-'+c.runId+'.json'))throw Error('OFFICE_TARGET_SCOPE');
// stageRoot already belongs to one immutable command. Repeating its full
// digest in the directory pushed ordinary Windows Python paths past MAX_PATH.
// Move an existing bound legacy stage intact before Python opens its files.
// This also recovers older partial effects whose original path was too long.
const legacy=path.join(c.stageRoot,'office-'+expected);
const job=path.join(c.stageRoot,'work');
if(!await fs.lstat(job).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e;})){
 const legacyReady=await regular(path.join(legacy,'ready.json')).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
 if(legacyReady){const state=await fs.lstat(legacy);if(!state.isDirectory()||state.isSymbolicLink())throw Error('OFFICE_STAGE_SCOPE');const ready=JSON.parse(legacyReady);if(ready.commandSha256!==expected||ready.directory!==path.basename(ready.directory))throw Error('OFFICE_READY_BINDING');await fs.rename(legacy,job);}
}
async function regular(p){const st=await fs.lstat(p);if(!st.isFile()||st.isSymbolicLink())throw Error('OFFICE_FILE_TYPE');return fs.readFile(p);}
async function current(){for(const s of c.sources){const p=s.path??path.resolve(c.sourceRoot,s.fileId);if(!s.path&&path.relative(c.sourceRoot,p)!==s.fileId)throw Error('OFFICE_SOURCE_SCOPE');const st=await fs.lstat(p),b=await regular(p);if(!st.isFile()||b.length!==s.size||hash(b)!==s.sha256||Math.abs(st.mtimeMs-Date.parse(s.modifiedAt))>1.1)throw Error('SOURCE_CHANGED');}}
function runPython(args){const r=spawnSync(options.python,isolatedPythonArguments(args),{encoding:'utf8',timeout:c.spec.kind==='pdf_ocr'?120000:22000,maxBuffer:1024*1024,env:documentEnvironment()});if(r.status!==0){
 // Return only a bounded constant-shaped codec reason, never document text or
 // a Python traceback. The caller can select a supported profile or inspect
 // verify instead of treating every controlled refusal as a connection fault.
 const code=String(r.stderr??'').split(/\r?\n/).map(line=>/^ValueError: ((?:DOCUMENT|OFFICE|WORD|XLSX|PDF)_[A-Z0-9_]{1,100})$/.exec(line)?.[1]).filter(Boolean).at(-1);
 if(code){console.log('PC_OFFICE_RESULT:'+JSON.stringify({error:{code}}));process.exit(1);}
 throw Error('OFFICE_CODEC_FAILED:'+JSON.stringify({status:r.status,error:r.error?.code,stderr:r.stderr?.slice(-1200),stdout:r.stdout?.slice(-1200)}));
 }return r.stdout;}
async function absent(p){return !(await fs.lstat(p).catch(e=>{if(e.code==='ENOENT')return null;throw e;}));}
async function publish(destination,bytes){
 // A temporary on the destination volume preserves no-clobber publication
 // when protected state and the chosen output directory are on different disks.
 const temporary=path.join(out,'.pc-office-'+c.runId+'-'+randomUUID()+'.tmp');
 try{
  const h=await fs.open(temporary,'wx',0o600);try{await h.writeFile(bytes);await h.sync();}finally{await h.close();}
  try{await fs.link(temporary,destination);}catch(e){if(e.code!=='EEXIST')throw e;if(!(await regular(destination)).equals(bytes))throw Error('OFFICE_TARGET_CHANGED');}
 }finally{await fs.rm(temporary,{force:true});}
}
await current();await fs.mkdir(job,{recursive:true,mode:0o700});if(await fs.realpath(job)!==job)throw Error('OFFICE_STAGE_SCOPE');
const readyPath=job+'/ready.json';let ready;
if(!(await absent(readyPath))){ready=JSON.parse(await regular(readyPath));if(ready.commandSha256!==expected||ready.directory!==path.basename(ready.directory))throw Error('OFFICE_READY_BINDING');}
else{
 const attempt=path.join(job,'attempt-'+randomUUID());await fs.mkdir(attempt,{mode:0o700});const s=c.spec;
 runPython([codec,s.kind,file,expected,attempt]);
 if(['workbook_refresh','workbook','workbook_edit'].includes(s.kind)){
  const destination=attempt+'/recalculated';await fs.mkdir(destination);
  await renderDocument(options,{input:attempt+'/workbook.xlsx',output:destination+'/workbook.xlsx',action:'recalculate',attempt});
  await fs.rename(destination+'/workbook.xlsx',attempt+'/workbook.xlsx');if(s.kind==='workbook_refresh'){runPython([codec,'validate-refresh',file,expected,attempt]);runPython([codec,'refresh-render',file,expected,attempt]);}else if(s.kind==='workbook_edit'){runPython([codec,'finalize-range-edit',file,expected,attempt]);runPython([codec,'render-range-edit',file,expected,attempt]);}else runPython([codec,'normalize-literals',file,expected,attempt]);
  if(s.kind==='workbook'&&s.pivots?.length){
   const native=options.rendererKind==='microsoft';runPython([codec,native?'validate-pivot-input':'create-pivots',file,expected,attempt]);const pivotDestination=attempt+'/pv';await fs.mkdir(pivotDestination);
   await renderDocument(options,{input:attempt+'/workbook.xlsx',output:pivotDestination+'/workbook.xlsx',action:native?'create-pivots':'recalculate',pivots:native?s.pivots:undefined,attempt});await fs.rename(pivotDestination+'/workbook.xlsx',attempt+'/workbook.xlsx');runPython([codec,'finalize-pivots',file,expected,attempt]);
  }
 }
 if(!['pdf_form','pdf_ocr','pdf_pages'].includes(s.kind)){
  if(fault==='render-failure')throw Error('OFFICE_RENDER_FAILED');
  const input=attempt+'/'+(s.kind.startsWith('word')?'report.docx':['workbook_refresh','workbook_edit'].includes(s.kind)?'pdf-input/workbook.xlsx':'workbook.xlsx');
  await renderDocument(options,{input,output:attempt+'/'+(s.kind.startsWith('word')?'report.pdf':'workbook.pdf'),action:'pdf',attempt});
 }
 runPython([codec,'validate',file,expected,attempt]);
 const names={workbook:['workbook.xlsx','workbook.pdf'],workbook_refresh:['workbook.xlsx','workbook.pdf'],word:['report.docx','report.pdf'],word_edit:['report.docx','report.pdf'],word_patch:['report.docx','report.pdf'],workbook_edit:['workbook.xlsx','workbook.pdf'],pdf_pages:['pages.pdf'],pdf_form:['form.pdf'],pdf_ocr:['searchable.pdf','ocr.json']}[s.kind],files=[];
 for(const n of names){const b=await regular(attempt+'/'+n);files.push({name:'office-'+c.runId+'-'+n,sha256:hash(b),size:b.length});}
 ready={version:1,commandSha256:expected,directory:path.basename(attempt),files};await fs.writeFile(readyPath,JSON.stringify(ready),{flag:'wx',mode:0o600});
}
const readyRoot=path.join(job,ready.directory);if(await fs.realpath(readyRoot)!==readyRoot)throw Error('OFFICE_READY_SCOPE');
runPython([codec,'validate',file,expected,readyRoot]);
await current();if(fault==='before-publish')process.exit(101);
for(const [i,f]of ready.files.entries()){
 if(path.basename(f.name)!==f.name||!f.name.startsWith('office-'+c.runId+'-'))throw Error('OFFICE_READY_FILE');
 const n=f.name.slice(('office-'+c.runId+'-').length),p=path.join(readyRoot,n),b=await regular(p);if(hash(b)!==f.sha256||b.length!==f.size)throw Error('OFFICE_READY_CHANGED');
 const destination=path.join(out,f.name);if(!(await absent(destination))){if(hash(await regular(destination))!==f.sha256)throw Error('OFFICE_TARGET_CHANGED');}else await publish(destination,b);
 if(fault==='partial-publish'&&i===0)process.exit(102);
}
await current();
const manifest={version:1,runId:c.runId,inputSha256:c.inputSha256,sources:c.sources.map(({fileId,sha256,size})=>({fileId,sha256,size})),files:ready.files},bytes=Buffer.from(JSON.stringify(manifest));
if(await absent(c.path))await publish(c.path,bytes);
else if(!(await regular(c.path)).equals(bytes))throw Error('OFFICE_MANIFEST_CONFLICT');
if(fault==='after-publish')process.exit(103);
console.log('PC_OFFICE_RESULT:'+JSON.stringify({version:1,path:c.path,sha256:hash(bytes),inputSha256:c.inputSha256,files:ready.files,reconciled:true}));
