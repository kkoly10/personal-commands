// A regex executes off the agent event loop so cancellation remains possible.
import {parentPort,workerData} from 'node:worker_threads';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {assertAllowedPath} from './path-policy.mjs';
const {args,config}=workerData;
const skipped={generated:0,protected:0,unreadable:0,oversized:0,binary:0,extension:0,changed:0,symlink:0};
let filesScanned=0,count=0,limited=false;
try{
 const pattern=args.regex?new RegExp(args.pattern,args.caseSensitive?'u':'iu'):null;
 const needle=args.caseSensitive?args.pattern:args.pattern.toLowerCase();
 const matches=text=>pattern?pattern.test(text):(args.caseSensitive?text:text.toLowerCase()).includes(needle);
 const root=await assertAllowedPath(args.path,config,{mustExist:true});
 const extensions=args.extensions?.length?new Set(args.extensions.map(e=>(e.startsWith('.')?e:'.'+e).toLowerCase())):null;
 const queue=[root],context=args.contextLines??0;
 const emit=row=>{parentPort.postMessage({row});count++;if(count>=args.maxResults)limited=true;};
 while(queue.length&&!limited){
  const current=queue.shift();
  let entries;try{entries=await fs.readdir(current,{withFileTypes:true});}catch{skipped.unreadable++;continue;}
  entries.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
  for(const entry of entries){
   if(limited)break;
   if((entry.name.startsWith('.')||['node_modules','dist','build'].includes(entry.name))&&!args.includeGenerated){skipped.generated++;continue;}
   const full=path.join(current,entry.name);
   try{await assertAllowedPath(full,config,{mustExist:true});}catch{skipped.protected++;continue;}
   if(entry.isSymbolicLink()){skipped.symlink++;continue;}
   if(entry.isDirectory()){queue.push(full);continue;}
   if(!entry.isFile())continue;
   if(filesScanned>=config.searchMaxFiles){limited=true;break;}filesScanned++;
   if(extensions&&!extensions.has(path.extname(entry.name).toLowerCase())){skipped.extension++;continue;}
   if(args.mode==='name'){if(matches(entry.name))emit({path:full,match:entry.name});continue;}
   // Recheck after opening and bind matches to the bytes actually scanned.
   let bytes,st;try{st=await fs.lstat(full);if(!st.isFile()||st.isSymbolicLink()){skipped.symlink++;continue;}if(st.size>config.searchMaxFileBytes){skipped.oversized++;continue;}
    const handle=await fs.open(full,'r');try{const a=await handle.stat();if(!a.isFile()||a.dev!==st.dev||a.ino!==st.ino){skipped.changed++;continue;}bytes=await handle.readFile();const b=await handle.stat();if(bytes.length>config.searchMaxFileBytes||a.size!==bytes.length||a.mtimeMs!==b.mtimeMs||a.size!==b.size){skipped.changed++;continue;}}finally{await handle.close();}
   }catch{skipped.unreadable++;continue;}
   const text=bytes.toString('utf8');if(text.includes('\0')||!Buffer.from(text).equals(bytes)){skipped.binary++;continue;}
   const lines=text?text.split(/\r?\n/):[];if(text.endsWith('\n'))lines.pop();
   const sourceSha256=createHash('sha256').update(bytes).digest('hex');
   for(let i=0;i<lines.length&&!limited;i++)if(matches(lines[i])){
    const clip=value=>({text:Array.from(value).slice(0,2000).join(''),truncated:Array.from(value).length>2000});
    emit({path:full,line:i+1,...clip(lines[i]),sourceSha256,context:lines.slice(Math.max(0,i-context),i+context+1).map((value,n)=>({line:Math.max(0,i-context)+n+1,...clip(value)}))});
   }
   parentPort.postMessage({progress:{filesScanned,skipped}});
  }
 }
 parentPort.postMessage({done:true,filesScanned,skipped,limited});
}catch(error){parentPort.postMessage({error:{code:error instanceof SyntaxError?'SEARCH_REGEX_INVALID':error.code??'SEARCH_FAILED',message:error.message}});}
