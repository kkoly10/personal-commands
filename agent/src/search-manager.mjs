import fs from 'node:fs/promises';
import {Worker} from 'node:worker_threads';
import {randomUUID} from 'node:crypto';
import {AgentError} from './errors.mjs';
import {assertAllowedPath} from './path-policy.mjs';

export const searchProperties={path:{type:'string'},pattern:{type:'string',minLength:1,maxLength:1000},mode:{type:'string',enum:['name','content']},regex:{type:'boolean'},contextLines:{type:'integer',minimum:0,maximum:10},caseSensitive:{type:'boolean'},maxResults:{type:'integer',minimum:1,maximum:1000},extensions:{type:'array',maxItems:50,items:{type:'string'}},includeGenerated:{type:'boolean'},timeoutMs:{type:'integer',minimum:100,maximum:120000}};
const fail=(code,message=code)=>{throw new AgentError(message,code);};
export class SearchManager{
 constructor(config){this.config=config;this.sessions=new Map();}
 owner(context){return context.ownerClientId??'legacy-mcp';}
 get(id,context={}){this.prune();const s=this.sessions.get(id);if(!s)fail('SEARCH_NOT_FOUND');if(s.owner!==this.owner(context)&&context.actorKind!=='human')fail('SEARCH_OWNER_MISMATCH');return s;}
 prune(){const now=Date.now();for(const [id,s]of this.sessions)if(s.status!=='running'&&now-s.finished>600000)this.sessions.delete(id);}
 async start(args,context={}){
  const policy=context.effectiveConfig??this.config;
  this.prune();if([...this.sessions.values()].filter(s=>s.status==='running').length>=4)fail('SEARCH_CAPACITY','At most four live searches.');
  while(this.sessions.size>=32){const oldest=[...this.sessions.values()].filter(s=>s.status!=='running').sort((a,b)=>a.finished-b.finished)[0];if(!oldest)break;this.sessions.delete(oldest.id);}
  const root=await assertAllowedPath(args.path,policy,{mustExist:true});if(!(await fs.stat(root)).isDirectory())fail('SEARCH_DIRECTORY_REQUIRED');
  const a={...args,path:root,mode:args.mode??'content',maxResults:args.maxResults??100};
  if(a.regex)try{new RegExp(a.pattern,a.caseSensitive?'u':'iu');}catch{fail('SEARCH_REGEX_INVALID');}
  const s={id:randomUUID(),owner:this.owner(context),actorKind:context.actorKind,status:'running',root,args:a,rows:[],bytes:0,filesScanned:0,skipped:{},started:Date.now()};
  s.done=new Promise(r=>{s.resolve=r;});this.sessions.set(s.id,s);
  let worker;try{worker=new Worker(new URL('./search-worker.mjs',import.meta.url),{workerData:{args:a,config:{allowedRoots:policy.allowedRoots,protectedRoots:policy.protectedRoots,searchMaxFiles:policy.searchMaxFiles,searchMaxFileBytes:policy.searchMaxFileBytes}},resourceLimits:{maxOldGenerationSizeMb:96},execArgv:[]});}catch{this.sessions.delete(s.id);s.resolve();fail('SEARCH_WORKER_START_FAILED');}s.worker=worker;
  const finish=(status,extra={})=>{if(s.status!=='running')return;s.status=status;Object.assign(s,extra);s.finished=Date.now();clearTimeout(s.timer);s.abortCleanup?.();s.termination=worker.terminate();s.termination.then(()=>{s.workerStopped=true;s.resolve();},()=>{s.workerStopped=false;s.terminationFailed=true;s.resolve();});};s.finish=finish;
  worker.on('message',m=>{
   if(s.status!=='running')return;
   if(m.row){const bytes=Buffer.byteLength(JSON.stringify(m.row));if(s.bytes+bytes>4*1024*1024){finish('limited',{reason:'SEARCH_BUFFER_LIMIT'});return;}s.rows.push(m.row);s.bytes+=bytes;}
   if(m.progress)Object.assign(s,m.progress);
   if(m.error)finish('failed',{error:m.error});
   if(m.done)finish(m.limited?'limited':'completed',{filesScanned:m.filesScanned,skipped:m.skipped});
  });
  worker.on('error',e=>finish('failed',{error:{code:'SEARCH_WORKER_FAILED',message:e.message}}));
  worker.on('exit',()=>finish('failed',{error:{code:'SEARCH_WORKER_EXITED'}}));
  s.timer=setTimeout(()=>finish('timed_out',{reason:'SEARCH_TIMEOUT'}),args.timeoutMs??30000);s.timer.unref();
  if(context.signal){const abort=()=>finish('cancelled');context.signal.addEventListener('abort',abort,{once:true});s.abortCleanup=()=>context.signal.removeEventListener('abort',abort);if(context.signal.aborted)abort();}
  return this.read({searchId:s.id},context);
 }
 read(args,context={}){
  const s=this.get(args.searchId,context),offset=args.offset??0,limit=args.limit??100;let used=3072;const results=[];
  for(const row of s.rows.slice(offset,offset+limit)){const cost=Buffer.byteLength(JSON.stringify(row))+1;if(used+cost>this.config.maxToolOutputBytes)break;results.push(row);used+=cost;}
  if(!results.length&&offset<s.rows.length)fail('SEARCH_OUTPUT_LIMIT','A result exceeds the output budget; use a smaller context.');
  const nextOffset=offset+results.length,truncated=s.status!=='completed'||nextOffset<s.rows.length;
  return {searchId:s.id,status:s.status,workerStopped:s.workerStopped===true,terminationFailed:s.terminationFailed===true,root:s.root,mode:s.args.mode,pattern:s.args.pattern,regex:s.args.regex??false,filesScanned:s.filesScanned,resultCount:s.rows.length,offset,nextOffset,moreAvailable:nextOffset<s.rows.length,truncated,skipped:s.skipped,exhaustive:s.status==='completed'&&s.workerStopped===true&&Object.values(s.skipped).every(n=>n===0),results,error:s.error??null,reason:s.reason??null,retention:'UP_TO_TEN_MINUTES_OR_32_SESSIONS_NO_RESTART_RECOVERY',discovery:{tool:'agent.capabilities',streamingTools:['filesystem.search_start','filesystem.search_read','filesystem.search_cancel'],regexRequiresExplicitFlag:true,instruction:'This response declares the actual query mode in regex. If the requested regex/context/streaming arguments are absent from your bound tool schema, inspect the current device catalog and invoke its native tool through devices.call with that same deviceId. Do not substitute formatted shell groups for native cursor pages. Literal searches never reinterpret punctuation.'},scope:{textOnly:s.args.mode==='content',includeGenerated:s.args.includeGenerated===true,maximumFiles:this.config.searchMaxFiles,maximumFileBytes:this.config.searchMaxFileBytes,regexDialect:'ECMASCRIPT_UNICODE_PER_LINE',contextLines:s.args.contextLines??0,consistency:'PER_FILE_BYTE_HASHES_NOT_ATOMIC_TREE_SNAPSHOT'}};
 }
 async cancel(args,context={}){const s=this.get(args.searchId,context);s.finish('cancelled');await s.done;return this.read({searchId:s.id},context);}
 async search(args,context={}){const first=await this.start(args,context),s=this.get(first.searchId,context);await s.done;const r=this.read({searchId:s.id,limit:1000},context);if(r.error)fail(r.error.code,r.error.message);return r;}
 async close(){this.stop();await Promise.all([...this.sessions.values()].map(s=>s.done));}
 stop({owner,includeHuman=true}={}){for(const s of this.sessions.values())if(s.status==='running'&&(!owner||s.owner===owner)&&(includeHuman||s.actorKind!=='human'))s.finish('cancelled');}
}
