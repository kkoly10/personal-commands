// Codecs perform document work; the existing DurableFlow owns orchestration.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const hash=b=>createHash('sha256').update(b).digest('hex');
const [file,expected,settings,fault='none']=process.argv.slice(2),raw=await fs.readFile(file);
if(hash(raw)!==expected)throw Error('OFFICE_INPUT_CHANGED');
const c=JSON.parse(raw),options=JSON.parse(settings),out=c.outputRoot,codec=fileURLToPath(new URL('./office-codec.py',import.meta.url));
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
async function current(){for(const s of c.sources){const p=path.resolve(c.sourceRoot,s.fileId);if(path.relative(c.sourceRoot,p)!==s.fileId)throw Error('OFFICE_SOURCE_SCOPE');const st=await fs.lstat(p),b=await regular(p);if(!st.isFile()||b.length!==s.size||hash(b)!==s.sha256||Math.abs(st.mtimeMs-Date.parse(s.modifiedAt))>1.1)throw Error('SOURCE_CHANGED');}}
function run(exe,args){const r=spawnSync(exe,args,{encoding:'utf8',timeout:22000,maxBuffer:1024*1024});if(r.status!==0)throw Error('OFFICE_CODEC_FAILED:'+JSON.stringify({status:r.status,error:r.error?.code,stderr:r.stderr?.slice(-1200),stdout:r.stdout?.slice(-1200)}));return r.stdout;}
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
 if(s.kind==='workbook'){
  const require=createRequire(path.join(options.workspace,'loader.mjs')),{Workbook,SpreadsheetFile}=await import(pathToFileURL(require.resolve('@oai/artifact-tool')).href);
  const wb=Workbook.create();for(const sheet of s.sheets)wb.worksheets.add(sheet.name);
  for(const sheet of s.sheets){
   const target=wb.worksheets.getItem(sheet.name);target.showGridLines=false;target.getRange(sheet.preview).format.font={name:'Helvetica Neue',size:11,color:'#172B4D'};target.getRange(sheet.preview).format.rowHeight=24;
   for(const cell of sheet.cells){const range=target.getRange(cell.address);if('formula'in cell)range.formulas=[[cell.formula]];else range.values=[[typeof cell.value==='string'&&cell.value.startsWith('=')?"'"+cell.value:cell.value]];if(cell.format)range.setNumberFormat(cell.format);}
   for(const [i,width]of sheet.widths.entries())target.getRangeByIndexes(0,i,Math.min(5000,Number(sheet.preview.match(/[0-9]+$/)[0])),1).format.columnWidth=width;
   if(sheet.chart){const chart=target.charts.add('bar',target.getRange(sheet.chart.range));chart.title=sheet.chart.title;chart.setPosition(...sheet.chart.position);chart.titleTextStyle.typeface='Helvetica Neue';}
  }
  wb.recalculate();await (await SpreadsheetFile.exportXlsx(wb)).save(attempt+'/workbook.xlsx');
  for(const [i,sheet]of s.sheets.entries()){const preview=await wb.render({sheetName:sheet.name,range:sheet.preview,scale:1,format:'png'});await fs.writeFile(attempt+'/sheet-'+i+'.png',new Uint8Array(await preview.arrayBuffer()),{flag:'wx'});}
  run(options.python,[codec,'prepare-xlsx',file,expected,attempt]);
 }else run(options.python,[codec,s.kind,file,expected,attempt]);
 if(s.kind==='workbook_refresh'){
  const destination=attempt+'/recalculated';await fs.mkdir(destination);
  const r=spawnSync(options.soffice,['-env:UserInstallation='+pathToFileURL(attempt+'/refresh-profile').href,'--headless','--convert-to','xlsx:Calc MS Excel 2007 XML','--outdir',destination,attempt+'/workbook.xlsx'],{encoding:'utf8',timeout:22000,maxBuffer:1024*1024});
  await fs.writeFile(attempt+'/refresh.json',JSON.stringify({exit:r.status,stdout:r.stdout,stderr:r.stderr}));if(r.status!==0)throw Error('OFFICE_REFRESH_FAILED');
  await fs.rename(destination+'/workbook.xlsx',attempt+'/workbook.xlsx');run(options.python,[codec,'validate-refresh',file,expected,attempt]);run(options.python,[codec,'refresh-render',file,expected,attempt]);
 }
 if(s.kind!=='pdf_form'){
  if(fault==='render-failure')throw Error('OFFICE_RENDER_FAILED');
  const input=attempt+'/'+(s.kind.startsWith('word')?'report.docx':s.kind==='workbook_refresh'?'pdf-input/workbook.xlsx':'workbook.xlsx'),fontconf=attempt+'/fonts.conf';
  await fs.writeFile(fontconf,'<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>/System/Library/Fonts</dir><dir>/System/Library/Fonts/Supplemental</dir><cachedir>'+attempt+'/font-cache</cachedir></fontconfig>');
  const r=spawnSync(options.soffice,['-env:UserInstallation='+pathToFileURL(attempt+'/lo-profile').href,'--headless','--convert-to','pdf','--outdir',attempt,input],{encoding:'utf8',timeout:22000,maxBuffer:1024*1024,env:{...process.env,FONTCONFIG_FILE:fontconf}});
  await fs.writeFile(attempt+'/render.json',JSON.stringify({inputSha256:hash(await regular(input)),exit:r.status,stdout:r.stdout,stderr:r.stderr}));if(r.status!==0)throw Error('OFFICE_RENDER_FAILED');
 }
 run(options.python,[codec,'validate',file,expected,attempt]);
 const names={workbook:['workbook.xlsx','workbook.pdf'],workbook_refresh:['workbook.xlsx','workbook.pdf'],word:['report.docx','report.pdf'],word_edit:['report.docx','report.pdf'],pdf_form:['form.pdf']}[s.kind],files=[];
 for(const n of names){const b=await regular(attempt+'/'+n);files.push({name:'office-'+c.runId+'-'+n,sha256:hash(b),size:b.length});}
 ready={version:1,commandSha256:expected,directory:path.basename(attempt),files};await fs.writeFile(readyPath,JSON.stringify(ready),{flag:'wx',mode:0o600});
}
const readyRoot=path.join(job,ready.directory);if(await fs.realpath(readyRoot)!==readyRoot)throw Error('OFFICE_READY_SCOPE');
run(options.python,[codec,'validate',file,expected,readyRoot]);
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
