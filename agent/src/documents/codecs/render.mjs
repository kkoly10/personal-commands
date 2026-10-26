import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import os from 'node:os';
import {calcRefresh} from './calc-refresh.mjs';
import {documentEnvironment} from '../isolated-runtime.mjs';
import {windowsPowerShellChildEnv} from '../../platform/windows-powershell-environment.mjs';

export async function renderDocument(options,{input,output,action,pivots,attempt}){
 let executable,args,env=documentEnvironment();
 if(options.rendererKind==='microsoft'){
  if(process.platform!=='win32')throw Error('MICROSOFT_RENDERER_REQUIRES_WINDOWS');
  const request=path.join(attempt,'native-'+randomUUID()+'.json');
  await fs.writeFile(request,JSON.stringify({input,output,action,...(pivots?{pivots}:{})}),{flag:'wx'});
  executable=path.join(process.env.SystemRoot??'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
  args=['-NoProfile','-STA','-NonInteractive','-ExecutionPolicy','Bypass','-File',fileURLToPath(new URL('./native-office.ps1',import.meta.url)),'-Request',request];
 }else{
  executable=options.soffice;
  args=['-env:UserInstallation='+pathToFileURL(path.join(attempt,'profile-'+randomUUID())).href,'--headless','--convert-to',action==='recalculate'?'xlsx:Calc MS Excel 2007 XML':'pdf','--outdir',path.dirname(output),input];
  // The slim Mac headless renderer needs explicit system font discovery.
  // Never apply those Mac directories on Windows.
  if(process.platform==='darwin'){
   const xml=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
   const fontconf=path.join(attempt,'fonts.conf');
   await fs.writeFile(fontconf,'<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig>'+['/System/Library/Fonts','/System/Library/Fonts/Supplemental','/Library/Fonts',path.join(os.homedir(),'Library/Fonts')].map(p=>'<dir>'+xml(p)+'</dir>').join('')+'<cachedir>'+xml(path.join(attempt,'font-cache'))+'</cachedir></fontconfig>');
   env={...env,FONTCONFIG_FILE:fontconf};
  }
 }
 const run=async(executable,args,{env,phase=action})=>{
  const r=spawnSync(executable,args,{encoding:'utf8',timeout:30000,maxBuffer:1024*1024,env:windowsPowerShellChildEnv(executable,env)});
  await fs.writeFile(path.join(attempt,'render-'+randomUUID()+'.json'),JSON.stringify({action,phase,rendererKind:options.rendererKind??'libreoffice',exit:r.status,error:r.error?.code,stdout:r.stdout,stderr:r.stderr}));
  if(r.error?.code==='ETIMEDOUT')throw Error('OFFICE_RENDER_OUTCOME_UNCERTAIN');
  if(r.status!==0)throw Error('OFFICE_RENDER_FAILED');
 };
 if(options.rendererKind!=='microsoft'&&action==='recalculate')await calcRefresh(executable,{input,output,attempt,env,run});
 else await run(executable,args,{env});
 const st=await fs.lstat(output).catch(e=>{if(e.code==='ENOENT')return null;throw e;});if(!st||!st.isFile()||st.isSymbolicLink()||st.size===0)throw Error('OFFICE_RENDER_OUTPUT_ABSENT');
}
