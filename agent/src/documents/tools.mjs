import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import * as z from 'zod/v4';
import {assertAllowedPath} from '../path-policy.mjs';
import {authorize} from '../policy.mjs';
import {AgentError} from '../errors.mjs';
import {jsonStable} from '../utils.mjs';
import {officeSpec} from './spec.mjs';
import {assertDocumentPython,isolatedPythonArguments,documentEnvironmentOverrides,documentWorkerNativeArgument} from './isolated-runtime.mjs';

const declaredWordPatchProfile='Frozen direct block indices, exact text preconditions, paragraph replace/insert/delete and simple table cells in document/header/footer. Insertion styleId selects an existing source paragraph style; default follows a valid declared next paragraph style; inheritStyle=true deliberately copies the anchor. Untouched OOXML parts preserved; tracked/field/bound text refused.';
const declaredWorkbookEditProfile='Typed rectangular literals and formulas; source package preserved with actual recalculated caches. Native chart-cache changes, pivots and advanced formula structures require separate qualification.';
const declaredPdfPagesProfile='Select/reorder/duplicate/merge pages, clockwise quarter-turns and crop boxes in source PDF coordinates. Crop is not redaction. Forms/signatures/encryption are not transformed by this profile.';
const fail=(code,message=code)=>{throw new AgentError(message,code);};
// Existing utils.sha256 serializes nonstrings. Source/codec bindings require
// the exact file bytes, including UTF-8, not Buffer's JSON representation.
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const script=name=>fileURLToPath(new URL(name,import.meta.url));
async function regular(file){const s=await fs.lstat(file);if(!s.isFile()||s.isSymbolicLink())fail('DOCUMENT_FILE_TYPE');return fs.readFile(file);}
async function absent(file){try{await fs.lstat(file);return false;}catch(e){if(e.code==='ENOENT')return true;throw e;}}
async function immutable(file,bytes){
 const tmp=file+'.'+randomUUID()+'.tmp';
 try{await fs.writeFile(tmp,bytes,{flag:'wx',mode:0o600});try{await fs.link(tmp,file);}catch(e){if(e.code!=='EEXIST')throw e;if(!(await regular(file)).equals(Buffer.from(bytes)))fail('DOCUMENT_OPERATION_CONFLICT');}}
 finally{await fs.rm(tmp,{force:true});}
}
export const documentReadSchema={type:'object',required:['path'],properties:{path:{type:'string'},includeStructure:{type:'boolean',description:'Source-hashed structural observation: actual DOCX paragraph style IDs and available styles, selected XLSX cell comments/number formats plus freeze panes/authored widths, and PDF media/crop boxes/rotation. Remains page/range bounded; not a complete arbitrary Office object model.'},styleOffset:{type:'integer',minimum:0,description:'Independent offset for the actual DOCX paragraph-style list when includeStructure=true; page size uses length. Inspect paragraphStylesNextOffset/Truncated separately from text pagination.'},sheet:{type:'string'},range:{type:'string',pattern:'^[A-Z]+[1-9][0-9]*:[A-Z]+[1-9][0-9]*$'},offset:{type:'integer',minimum:0},length:{type:'integer',minimum:1,maximum:1000},expectedSha256:{type:'string',pattern:'^[a-f0-9]{64}$'},ocr:{type:'string',enum:['auto','always','never'],description:'Local native OCR for raster images and PDF pages. auto preserves digital text and recognizes scanned or hybrid pages containing raster content. Hybrid results retain digitalText and ocrText and may contain duplicate lines. Inspect completeTextExtraction, ocrComplete and per-page errors; recognition accuracy is not guaranteed.'},ocrLanguage:{type:'string',pattern:'^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,2}$'},ocrDpi:{type:'integer',minimum:72,maximum:300},ocrRotation:{type:'integer',enum:[0,90,180,270],description:'Explicit clockwise rotation for OCR of each selected PDF page or raster/TIFF frame, after stored rotation/EXIF normalization. Does not modify the source. Use offset/length to select a particular page.'}},additionalProperties:false};
export const documentGenerateSchema={type:'object',required:['outputDirectory','operationKey','spec'],properties:{outputDirectory:{type:'string'},operationKey:{type:'string',minLength:8,maxLength:128},spec:z.toJSONSchema(officeSpec,{target:'draft-7'})},additionalProperties:false};
export const documentVerifySchema={type:'object',required:['operationKey'],properties:{operationKey:{type:'string',minLength:8,maxLength:128}},additionalProperties:false};

export function createDocumentTools(config,manager,{workerFault='none'}={}){
 const options={python:config.documentBackends?.python??'python3',soffice:config.documentBackends?.soffice??'soffice',rendererKind:config.documentBackends?.rendererKind??'libreoffice',workspace:config.documentBackends?.workspace??path.resolve(fileURLToPath(new URL('../../',import.meta.url))),node:config.documentBackends?.node??process.execPath};
 const stateRoot=path.join(config.stateDir,'documents');
 async function privateDir(dir){await fs.mkdir(dir,{recursive:true,mode:0o700});if((await fs.lstat(dir)).isSymbolicLink()||await fs.realpath(dir)!==dir)fail('DOCUMENT_STATE_SCOPE');}
 async function processResult(executable,args,context,{frame='PC_DOCUMENT_RESULT:',timeoutMs=60000,readOnly=false}={}){
  if(config.documentBackends?.configurationError)fail(config.documentBackends.configurationError);
  if(executable===options.python){await assertDocumentPython(executable,{cwd:stateRoot});args=isolatedPythonArguments(args);}
  await authorize(context.effectiveConfig??config,{capability:'process',rawProcess:true,sideEffect:!readOnly,toolName:'process.exec'},{executable,args},context);
  const r=await manager.exec({executable,args,cwd:stateRoot,env:documentEnvironmentOverrides(),timeoutMs,...context});
  const frames=r.lines.filter(x=>x.kind==='stdout'&&x.text.startsWith(frame)).map(x=>x.text.slice(frame.length));
  if(r.timedOut||r.signal||r.truncated||r.resourceLimitExceeded)fail('DOCUMENT_OUTCOME_UNCERTAIN','Inspect documents.verify before attempting a new effect.');
  let value;try{if(frames.length!==1)throw Error();value=JSON.parse(frames[0]);}catch{fail(r.exitCode===0?'DOCUMENT_RESULT_INVALID':'DOCUMENT_BACKEND_FAILED');}
  if(r.exitCode!==0||value.error)fail(value.error?.code??'DOCUMENT_BACKEND_FAILED');
  return value;
 }
 async function capture(file){
  const p=await assertAllowedPath(file,config,{mustExist:true}),before=await fs.stat(p);
  if(before.size>config.maxReadBytes)fail('FILE_TOO_LARGE');
  const bytes=await regular(p),after=await fs.stat(p);
  if(before.size!==bytes.length||after.size!==bytes.length||before.mtimeMs!==after.mtimeMs)fail('DOCUMENT_SOURCE_CHANGED');
  return {path:p,bytes,sha256:sha256(bytes),size:bytes.length,modifiedAt:before.mtime.toISOString()};
 }
 const ownerJob=(key,context)=>path.join(stateRoot,sha256((context.ownerClientId??'legacy-mcp')+'\0'+key));
 async function observation(job,context){
  const raw=await regular(path.join(job,'command.json')),command=JSON.parse(raw),digest=sha256(raw);
  let confirmed;
  if(!await absent(path.join(job,'confirmed.json'))){confirmed=JSON.parse(await regular(path.join(job,'confirmed.json')));if(confirmed.commandSha256!==digest)fail('DOCUMENT_OPERATION_CONFLICT');}
  await assertAllowedPath(command.outputRoot,config,{mustExist:true});
  const actual=await processResult(options.python,[script('codecs/office-codec.py'),'observe',path.join(job,'command.json'),digest],context,{frame:'',readOnly:true,timeoutMs:command.spec.kind==='pdf_ocr'?120000:60000});
  if(actual.state==='published'){
   if(confirmed&&jsonStable(confirmed.artifact)!==jsonStable(actual.artifact))fail('DOCUMENT_TARGET_CHANGED');
   // A readback of a committed manifest is durable knowledge even when the
   // publishing worker died before its ACK. Never forget it and recreate lost files.
   await immutable(path.join(job,'confirmed.json'),Buffer.from(JSON.stringify({commandSha256:digest,artifact:actual.artifact})));
   return {...actual,commandSha256:digest};
  }
  if(!await absent(path.join(job,'confirmed.json'))||actual.state==='conflicting')fail('DOCUMENT_TARGET_CHANGED');
  return {...actual,commandSha256:digest};
 }
 return {
  async status(_args={},context={}){
   await privateDir(stateRoot);
   const probe="import importlib.metadata as m,json,sys;sys.path.insert(0,"+JSON.stringify(path.dirname(script('ocr.py')))+");from ocr import status;packages={d.metadata.get('Name','').lower():d.version for d in m.distributions()};print('PC_DOCUMENT_RESULT:'+json.dumps({'python':sys.version.split()[0],'ocr':status(),'ocrDependencies':{n:packages.get(n.lower()) for n in ['Pillow','pypdfium2','reportlab']},'dependencies':{n:m.version(n) for n in ['python-docx','openpyxl','pypdf','pdfplumber','lxml']}}))";
   try{
    const installed=await processResult(options.python,['-c',probe],context,{readOnly:true});
    const candidates=path.isAbsolute(options.soffice)?[options.soffice]:(process.env.PATH??'').split(path.delimiter).map(p=>path.join(p,options.soffice));
    const rendererFileFound=(await Promise.all(candidates.map(p=>fs.stat(p).then(s=>s.isFile(),()=>false)))).some(Boolean);
    const workbookRendererFound=options.rendererKind==='microsoft'?process.platform==='win32'&&await fs.stat(path.join(path.dirname(options.soffice),'EXCEL.EXE')).then(s=>s.isFile(),()=>false):rendererFileFound;
    const spreadsheetCodecFound=Boolean(installed.dependencies.openpyxl);
    const ocrReady=installed.ocr.available&&Boolean(installed.ocrDependencies.Pillow&&installed.ocrDependencies.pypdfium2),ocrExportReady=ocrReady&&Boolean(installed.ocrDependencies.reportlab);
    return {available:true,...installed,profiles:{read:true,pdf_form:true,pdf_ocr:ocrExportReady,word:rendererFileFound,word_edit:rendererFileFound,word_patch:rendererFileFound,pdf_pages:true,workbook_edit:workbookRendererFound,workbook:workbookRendererFound&&spreadsheetCodecFound,workbook_refresh:workbookRendererFound},features:{structuralReadback:{argument:{includeStructure:true},docx:['styleId','paragraphStyles'],xlsx:['comment','numberFormat','freezePanes','columnDimensions'],pdf:['mediaBox','cropBox','rotation']},readFormats:['docx','xlsx','pdf','png','jpg','jpeg','tif','tiff'],word:{create:true,literalTemplateEdit:true,structuralPatch:true,structuralPatchProfile: declaredWordPatchProfile,arbitraryObjectEdit:false},workbook:{create:true,rangeEdits:true,rangeEditProfile: declaredWorkbookEditProfile,formulas:true,charts:true,existingPivotRefresh:true,newPivotCreation:true,pivotAggregates:['sum','count','average','min','max'],pivotCreationProfile:'worksheet source, row/column dimensions, declared page filters, normal measures, grand totals; independently checked after native refresh',existingPivotRefreshProfile:'Frozen-original tabular row/column dimensions, page-member filters and multiple normal sum/count/average/min/max measures; every result and cache independently checked. Inspect verificationCoverage for unsupported grouping, subtotals and other profiles.'},pdf:{extractText:true,pageComposition:true,pageCompositionProfile: declaredPdfPagesProfile,forms:true,flatten:true,ocr:ocrReady,ocrEngine:installed.ocr.engine??null,searchablePdfExport:ocrExportReady,searchablePdfProfile:'Local native OCR, original PDF visuals or image/TIFF pages, invisible available-font text layer, source-bound audit and immutable readback; exact transcription and complex-script shaping are not certified.'},presentations:{pptx:false},qualification:'Profile/backend-specific acceptance; status probes dependencies, native OCR and renderer files, not licensed Office readiness or this document outcome.'},rendererKind:options.rendererKind,rendererFileFound,spreadsheetCodecFound,nativeMicrosoftQualified:false};
   }
   catch(e){return {available:false,reasonCode:e.code??'DOCUMENT_BACKEND_UNAVAILABLE',requires:['Python with python-docx, openpyxl, pypdf, pdfplumber, lxml','qualified renderer for Word/workbook calculation and PDF export'],nativeMicrosoftQualified:false};}
  },
  async read(args,context={}){
   const source=await capture(args.path),format=path.extname(source.path).slice(1).toLowerCase();if(args.expectedSha256&&args.expectedSha256!==source.sha256)fail('DOCUMENT_SOURCE_CHANGED');if(!['docx','xlsx','pdf','png','jpg','jpeg','tif','tiff'].includes(format))fail('DOCUMENT_FORMAT_UNSUPPORTED');
   await privateDir(stateRoot);const job=await fs.mkdtemp(path.join(stateRoot,'read-'));
   try{
    const capturedPath=path.join(job,'source.'+format);await fs.writeFile(capturedPath,source.bytes,{flag:'wx',mode:0o600});
    const resultPath=path.join(job,'result.json'),request={...args,format,capturedPath,resultPath,sha256:source.sha256};delete request.path;
    await fs.writeFile(path.join(job,'read.json'),JSON.stringify(request),{flag:'wx',mode:0o600});
    const receipt=await processResult(options.python,[script('read.py'),path.join(job,'read.json')],context,{readOnly:true});
    const bytes=await regular(resultPath);if(bytes.length!==receipt.size||sha256(bytes)!==receipt.sha256)fail('DOCUMENT_READBACK_FAILED');
    if(bytes.length>config.maxToolOutputBytes)fail('DOCUMENT_READ_LIMIT','Request a smaller document page or cell range.');
    const result=JSON.parse(bytes);
    const current=await capture(source.path);if(current.sha256!==source.sha256||current.modifiedAt!==source.modifiedAt)fail('DOCUMENT_SOURCE_CHANGED');
    return {...result,path:source.path,sourceSha256:source.sha256,sourceSize:source.size,structureIncluded:args.includeStructure===true&&['docx','xlsx','pdf'].includes(format),structuralReadback:args.includeStructure===true?'Selected page/range metadata from these same captured source bytes.':'For requested formatting, style or geometry verification, repeat this read with includeStructure=true and expectedSha256=sourceSha256. If the host schema lacks includeStructure, inspect the current device catalog and call documents.read through devices.call on the same device.'};
   }finally{await fs.rm(job,{recursive:true,force:true});}
  },
  async verify(args,context={}){
   await privateDir(stateRoot);const job=ownerJob(args.operationKey,context);
   if(await absent(path.join(job,'command.json')))fail('DOCUMENT_OPERATION_NOT_FOUND');
   return observation(job,context);
  },
  async generate(args,context={}){
   const parsed=officeSpec.safeParse(args.spec);if(!parsed.success)fail('DOCUMENT_SPEC_INVALID');const spec=parsed.data;
   if(spec.kind==='word'&&spec.table&&!spec.table.every(r=>r.length===spec.table[0].length))fail('OFFICE_TABLE_SHAPE');
   if(spec.kind==='workbook')for(const s of spec.sheets){if(new Set(s.cells.map(c=>c.address)).size!==s.cells.length)fail('OFFICE_CELL_AMBIGUOUS');}
   if(spec.kind==='workbook'&&new Set(spec.sheets.map(s=>s.name.toLowerCase())).size!==spec.sheets.length)fail('OFFICE_SHEET_AMBIGUOUS');
   const output=await assertAllowedPath(args.outputDirectory,config,{mustExist:true});if(!(await fs.stat(output)).isDirectory())fail('DOCUMENT_OUTPUT_DIRECTORY');
   await privateDir(stateRoot);const job=ownerJob(args.operationKey,context);await privateDir(job);await privateDir(path.join(job,'stage'));
   const request={outputDirectory:output,spec},requestBytes=Buffer.from(jsonStable(request));
   await immutable(path.join(job,'request.json'),requestBytes);
   if(!await absent(path.join(job,'command.json'))){const actual=await observation(job,context);if(actual.state==='published')return {...actual.artifact,...(actual.verificationCoverage?{verificationCoverage:actual.verificationCoverage}:{}),reconciled:true,evidenceLevel:'CODEC_READBACK_NOT_NATIVE_MICROSOFT'};}
   else{
    const sources=[];let sourceRoot=job;
    if(spec.template){const source=await capture(spec.template);sourceRoot=path.dirname(source.path);spec.template=path.basename(source.path);sources.push({fileId:spec.template,path:source.path,sha256:source.sha256,size:source.size,modifiedAt:source.modifiedAt,bytes:source.bytes.toString('base64')});}
    if(spec.kind==='pdf_pages'){const captured=[];for(const [i,file]of spec.additionalTemplates.entries()){const source=await capture(file);let fileId='additional-'+i+'.pdf';while(sources.some(s=>s.fileId===fileId))fileId='_'+fileId;sources.push({fileId,path:source.path,sha256:source.sha256,size:source.size,modifiedAt:source.modifiedAt,bytes:source.bytes.toString('base64')});captured.push(fileId);}spec.additionalTemplates=captured;}
    const runId=sha256(job).slice(0,32),command={version:1,runId,sourceRoot,outputRoot:output,stageRoot:path.join(job,'stage'),path:path.join(output,'office-'+runId+'.json'),spec,sources,inputSha256:sha256(requestBytes)};
    await immutable(path.join(job,'command.json'),Buffer.from(JSON.stringify(command)));
   }
   const raw=await regular(path.join(job,'command.json')),digest=sha256(raw);
   const result=await processResult(options.node,[script('codecs/office-worker.mjs'),path.join(job,'command.json'),digest,JSON.stringify(options),workerFault,documentWorkerNativeArgument()],context,{frame:'PC_OFFICE_RESULT:',timeoutMs:spec.kind==='pdf_ocr'?180000:120000});
   const actual=await observation(job,context);if(actual.state!=='published'||actual.artifact.sha256!==result.sha256)fail('DOCUMENT_READBACK_FAILED');
   await immutable(path.join(job,'confirmed.json'),Buffer.from(JSON.stringify({commandSha256:digest,artifact:actual.artifact})));
   return {...actual.artifact,...(actual.verificationCoverage?{verificationCoverage:actual.verificationCoverage}:{}),reconciled:true,evidenceLevel:'CODEC_READBACK_NOT_NATIVE_MICROSOFT'};
  }
 };
}
