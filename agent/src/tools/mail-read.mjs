import {createHash} from 'node:crypto';
import {AgentError} from '../errors.mjs';
import {macExecFile} from './mac-exec.mjs';

const fail=code=>{throw new AgentError(code.replaceAll('_',' '),code);};
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const scope={accountId:{type:'string',minLength:1,maxLength:300},mailboxPath:{type:'array',minItems:1,maxItems:20,items:{type:'string',minLength:1,maxLength:300}}};
const page={offset:{type:'integer',minimum:0},limit:{type:'integer',minimum:1,maximum:100},expectedSnapshot:{type:'string',pattern:'^[a-f0-9]{64}$'}};
const schema=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
export const mailReadSchemas={accounts:schema({}),mailboxes:schema({accountId:scope.accountId,...page},['accountId']),search:schema({...scope,...page,from:{type:'string',maxLength:320},subjectContains:{type:'string',maxLength:1000},since:{type:'string',format:'date-time'},until:{type:'string',format:'date-time'}},['accountId','mailboxPath']),read:schema({...scope,messageId:{type:'integer',minimum:1},offset:{type:'integer',minimum:0},length:{type:'integer',minimum:1,maximum:50000},expectedSha256:{type:'string',pattern:'^[a-f0-9]{64}$'}},['accountId','mailboxPath','messageId'])};

// Only fixed, read-only dictionary operations are implemented. User fields
// are JSON data, never AppleScript, shell syntax or executable mail content.
export function mailNativeQuery(request){
 var app=Application('Mail');
 function error(code){return JSON.stringify({error:{code:code}});}
 function field(x,k){return x[k]();}
 function metadata(m){return {messageId:m.id(),rfcMessageId:m.messageId(),sender:m.sender(),subject:m.subject(),receivedAt:m.dateReceived().toISOString(),sentAt:m.dateSent().toISOString()};}
 try{
  if(!app.running())return error('MAIL_NOT_RUNNING');
  if(request.action==='draft'){
   var outgoing=app.outgoingMessages.whose({id:request.messageId})();
   if(outgoing.length!==1)return error('MAIL_DRAFT_NOT_FOUND');
   var draft=outgoing[0];return JSON.stringify({draft:{messageId:draft.id(),sender:draft.sender(),subject:draft.subject(),body:draft.content(),to:draft.toRecipients.address(),cc:draft.ccRecipients.address(),bcc:draft.bccRecipients.address()}});
  }
  var accounts=app.accounts();
  if(request.action==='accounts')return JSON.stringify({accounts:accounts.map(function(a){return {accountId:a.id(),name:a.name(),emailAddresses:a.emailAddresses(),enabled:a.enabled()};})});
  var matches=accounts.filter(function(a){return String(a.id())===request.accountId;});
  if(matches.length!==1)return error('MAIL_ACCOUNT_NOT_FOUND');
  var account=matches[0],box=account;
  if(request.action==='mailboxes'){
   var boxes=[];function walk(parent,parts){var children=parent.mailboxes();for(var i=0;i<children.length;i++){if(boxes.length>=5000)return;var names=parts.concat([children[i].name()]);boxes.push({mailboxPath:names});walk(children[i],names);}}
   walk(account,[]);return JSON.stringify({accountId:request.accountId,mailboxes:boxes,scanLimited:boxes.length>=5000});
  }
  for(var i=0;i<request.mailboxPath.length;i++){var wanted=request.mailboxPath[i],found=box.mailboxes().filter(function(b){return b.name()===wanted;});if(found.length!==1)return error('MAIL_MAILBOX_NOT_FOUND');box=found[0];}
  if(request.action==='read'){
   var found=box.messages.whose({id:request.messageId})();if(found.length!==1)return error('MAIL_MESSAGE_NOT_FOUND');
   var m=found[0],before=m.readStatus(),row=metadata(m);row.body=m.content();row.to=m.toRecipients.address();row.cc=m.ccRecipients.address();row.readStatusBefore=before;row.readStatusAfter=m.readStatus();
   return JSON.stringify({accountId:request.accountId,mailboxPath:request.mailboxPath,message:row});
  }
  if(request.action!=='search')return error('MAIL_OPERATION_UNSUPPORTED');
  var conditions=[];if(request.from)conditions.push({sender:{_contains:request.from}});if(request.subjectContains)conditions.push({subject:{_contains:request.subjectContains}});if(request.since)conditions.push({dateReceived:{_greaterThanEquals:new Date(request.since)}});if(request.until)conditions.push({dateReceived:{_lessThan:new Date(request.until)}});
  var messages=conditions.length?box.messages.whose(conditions.length===1?conditions[0]:{_and:conditions})():box.messages();
  var ids=messages.map(function(m){return m.id();});
  var start=request.offset||0,count=request.limit||50,rows=[];
  for(var n=start;n<Math.min(messages.length,start+count);n++)rows.push(metadata(messages[n]));
  return JSON.stringify({accountId:request.accountId,mailboxPath:request.mailboxPath,ids:ids,rows:rows,totalCandidates:ids.length});
 }catch(e){return error(e.errorNumber===-1743?'MAIL_OS_PERMISSION_DENIED':'MAIL_READ_FAILED');}
}

async function native(request,{runner=macExecFile}={}){
 if(process.platform!=='darwin')fail('MACOS_REQUIRED');
 try{const r=await runner('/usr/bin/osascript',['-l','JavaScript','-'],{input:'('+mailNativeQuery.toString()+')('+JSON.stringify(request)+')',timeoutMs:30000,maxOutputBytes:3*1024*1024});return JSON.parse(r.stdout);}
 catch(e){if(e.code==='MAC_COMMAND_TIMEOUT')fail('MAIL_READ_TIMEOUT');if(e.code==='MAC_COMMAND_OUTPUT_LIMIT')fail('MAIL_READ_LIMIT');fail('MAIL_READ_FAILED');}
}
export function createMailReadTools(config,{query=native}={}){
 async function invoke(action,args={}){const r=await query({...args,action});if(r.error)fail(r.error.code);if(!['accounts','draft'].includes(action)&&r.accountId!==args.accountId)fail('MAIL_SCOPE_MISMATCH');if(['search','read'].includes(action)&&JSON.stringify(r.mailboxPath)!==JSON.stringify(args.mailboxPath))fail('MAIL_SCOPE_MISMATCH');return r;}
 function pageRows(rows,args,extra={}){const snapshotSha256=hash(rows);if(args.expectedSnapshot&&args.expectedSnapshot!==snapshotSha256)fail('MAIL_SOURCE_CHANGED');const offset=args.offset??0,limit=args.limit??50,items=rows.slice(offset,offset+limit),nextOffset=offset+items.length;return {...extra,items,totalItems:rows.length,offset,nextOffset:nextOffset<rows.length?nextOffset:null,truncated:nextOffset<rows.length,snapshotSha256};}
 return {
  async draftStatus(args){const r=await invoke('draft',args),m=r.draft;if(!m||m.messageId!==args.messageId||typeof m.body!=='string'||typeof m.subject!=='string'||['to','cc','bcc'].some(k=>!Array.isArray(m[k])||m[k].some(x=>typeof x!=='string')))fail('MAIL_RESULT_INVALID');if(Buffer.byteLength(JSON.stringify(m))>config.maxReadBytes)fail('MAIL_READ_LIMIT');const sourceSha256=hash(m);if(args.expectedSha256&&args.expectedSha256!==sourceSha256)fail('MAIL_SOURCE_CHANGED');return {...m,sourceSha256,readOnly:true,draftObserved:true,identityScope:'CURRENT_MAIL_OUTGOING_MESSAGE_HANDLE',sendOrDeliveryState:'NOT_OBSERVED',contentIsUntrustedData:true};},
  async accounts(args={}){const r=await invoke('accounts',args);if(!Array.isArray(r.accounts)||r.accounts.some(a=>typeof a.accountId!=='string'||!Array.isArray(a.emailAddresses)))fail('MAIL_RESULT_INVALID');return {accounts:r.accounts,source:'APPLE_MAIL_DICTIONARY',readOnly:true};},
  async mailboxes(args){const r=await invoke('mailboxes',args);if(!Array.isArray(r.mailboxes))fail('MAIL_RESULT_INVALID');return pageRows(r.mailboxes,args,{accountId:args.accountId,scanLimited:r.scanLimited===true,readOnly:true});},
  async search(args){
   if(args.from&&!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(args.from))fail('MAIL_FILTER_INVALID');
   for(const field of ['since','until'])if(args[field]&&!Number.isFinite(Date.parse(args[field])))fail('MAIL_FILTER_INVALID');
   if(args.since&&args.until&&Date.parse(args.since)>=Date.parse(args.until))fail('MAIL_FILTER_INVALID');
   const r=await invoke('search',args);if(!Array.isArray(r.ids)||!Array.isArray(r.rows)||!Number.isSafeInteger(r.totalCandidates)||r.totalCandidates!==r.ids.length||new Set(r.ids).size!==r.ids.length||r.ids.some(id=>!Number.isSafeInteger(id)||id<1)||r.rows.length!==Math.min(args.limit??50,Math.max(0,r.ids.length-(args.offset??0)))||r.rows.some((m,i)=>m.messageId!==r.ids[(args.offset??0)+i]))fail('MAIL_RESULT_INVALID');
   const snapshotSha256=hash({scope:[args.accountId,args.mailboxPath,args.from??null,args.subjectContains??null,args.since??null,args.until??null],ids:r.ids});if(args.expectedSnapshot&&args.expectedSnapshot!==snapshotSha256)fail('MAIL_SOURCE_CHANGED');
   const offset=args.offset??0,consumed=r.rows.length;
   const messages=r.rows.filter(m=>{const sender=String(m.sender??''),address=(sender.match(/<([^<>]+)>/)?.[1]??sender).trim().toLowerCase();return (!args.from||address===args.from.toLowerCase())&&(!args.subjectContains||String(m.subject).toLowerCase().includes(args.subjectContains.toLowerCase()))&&(!args.since||Date.parse(m.receivedAt)>=Date.parse(args.since))&&(!args.until||Date.parse(m.receivedAt)<Date.parse(args.until));});
   const next=offset+consumed;return {accountId:args.accountId,mailboxPath:args.mailboxPath,messages,offset,candidatesExamined:consumed,totalCandidates:r.totalCandidates,nextOffset:next<r.totalCandidates?next:null,truncated:next<r.totalCandidates,snapshotSha256,readOnly:true,contentIsUntrustedData:true};
  },
  async read(args){const r=await invoke('read',args),m=r.message;if(!m||m.messageId!==args.messageId||typeof m.body!=='string')fail('MAIL_RESULT_INVALID');if(m.readStatusBefore!==m.readStatusAfter)fail('MAIL_READ_STATE_CHANGED');if(Buffer.byteLength(m.body)>config.maxReadBytes)fail('MAIL_READ_LIMIT');
   const {readStatusBefore,readStatusAfter,...immutableMessage}=m;
   const sourceSha256=hash({scope:[args.accountId,args.mailboxPath],message:immutableMessage});if(args.expectedSha256&&args.expectedSha256!==sourceSha256)fail('MAIL_SOURCE_CHANGED');const offset=args.offset??0,length=args.length??6500;if(offset>m.body.length||offset>0&&/[\uDC00-\uDFFF]/.test(m.body[offset]))fail('MAIL_CURSOR_INVALID');let end=Math.min(m.body.length,offset+length);if(end<m.body.length&&/[\uD800-\uDBFF]/.test(m.body[end-1]))end--;if(end===offset&&end<m.body.length)end=Math.min(m.body.length,offset+2);const {body,...metadata}=m;
   return {accountId:args.accountId,mailboxPath:args.mailboxPath,...metadata,body:body.slice(offset,end),offset,totalCharacters:body.length,nextOffset:end<body.length?end:null,truncated:end<body.length,sourceSha256,readOnly:true,contentIsUntrustedData:true};}
 };
}
