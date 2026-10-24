import {responseState} from './model.mjs';

export function basename(path='') { return path.replace(/[\\/]+$/,'').split(/[\\/]/).at(-1) || path; }
export function formatBytes(size) {
  if (!Number.isFinite(size)) return '—';
  if (size < 1024) return size + ' B';
  if (size < 1024 * 1024) return (size / 1024).toFixed(1) + ' KB';
  return (size / (1024 * 1024)).toFixed(1) + ' MB';
}
export function parentPath(value, platform) {
  if (platform !== 'win32') { const clean=value.replace(/\/+$/,'')||'/'; return clean.slice(0,clean.lastIndexOf('/'))||'/'; }
  const clean=value.replaceAll('/','\\').replace(/\\+$/,'');
  if (/^[a-z]:$/i.test(clean)) return clean+'\\';
  if (clean.startsWith('\\\\')) { const parts=clean.slice(2).split('\\'); return '\\\\'+parts.slice(0,Math.max(2,parts.length-1)).join('\\'); }
  const parent=clean.slice(0,clean.lastIndexOf('\\'));
  return /^[a-z]:$/i.test(parent)?parent+'\\':parent||value;
}
export function homeLocation(home, platform, location) {
  if (!['Home','Documents','Downloads','Desktop'].includes(location)) throw Error('Choose a known folder.');
  if (typeof home!=='string'||!home) throw Error('This computer did not report its home folder.');
  return location==='Home'?home:home.replace(/[\\/]+$/,'')+(platform==='win32'?'\\':'/')+location;
}

// Every asynchronous directory view has an exact computer and request epoch.
// Pagination is a snapshot continuation, never a new listing guessed by name.
export class FileView {
  constructor() { this.epoch=0; this.clear(); }
  clear() { this.epoch++;this.deviceId='';this.path='';this.entries=[];this.nextOffset=null;this.snapshot='';this.partial=false;this.status='idle';this.error='';this.home=''; }
  select(id) { this.clear();this.deviceId=id; }
  begin(path,{append=false}={}) {
    if (typeof path!=='string'||!path.trim()) throw Error('Choose a folder or enter its path.');
    if (append&&(!Number.isSafeInteger(this.nextOffset)||!this.snapshot)) throw Error('This directory page is incomplete. Open the folder again.');
    this.status='loading';this.error='';
    return {epoch:++this.epoch,deviceId:this.deviceId,path,append,offset:append?this.nextOffset:0,snapshot:append?this.snapshot:null};
  }
  current(ticket) { return ticket.epoch===this.epoch&&ticket.deviceId===this.deviceId; }
  accept(ticket,value) {
    if (!this.current(ticket)) return false;
    if (!value||typeof value.root!=='string'||!Array.isArray(value.entries)||value.entries.some(e=>!e||typeof e.path!=='string'||!['file','directory','symlink'].includes(e.type))) throw Error('The directory response was incomplete.');
    if (ticket.append&&(value.root!==this.path||value.snapshotSha256!==ticket.snapshot||value.offset!==ticket.offset)) throw Error('This directory changed. Open it again to see the current files.');
    if (value.moreAvailable&&(!Number.isSafeInteger(value.nextOffset)||value.nextOffset<=ticket.offset||!/^[a-f0-9]{64}$/.test(value.snapshotSha256??''))) throw Error('The directory continuation was incomplete.');
    this.entries=(ticket.append?[...this.entries,...value.entries]:value.entries).slice(0,1000);
    this.path=value.root;this.snapshot=value.snapshotSha256??'';
    this.nextOffset=this.entries.length<1000&&value.moreAvailable?value.nextOffset:null;
    this.partial=!!value.truncated||!!value.scanLimited||Object.values(value.skipped??{}).some(x=>Number(x)>0)||this.entries.length===1000;
    this.status='ready';return true;
  }
  reject(ticket,error) { if (!this.current(ticket)) return false;this.status='error';this.error=error.message;return true; }
}

export class DraftStore {
  constructor(limit=8) { this.limit=limit;this.values=new Map(); }
  key(id,tool) { return id+'\0'+tool; }
  set(id,tool,values) {
    if (tool.startsWith('credential.')||JSON.stringify(values).length>80000) return;
    const key=this.key(id,tool);this.values.delete(key);this.values.set(key,{...values});
    while(this.values.size>this.limit)this.values.delete(this.values.keys().next().value);
  }
  get(id,tool) { const value=this.values.get(this.key(id,tool));return value?{...value}:null; }
  clear() { this.values.clear(); }
}
export function fieldGroups(name,schema) {
  const required=new Set(schema.required??[]),common={
    'process.exec':['args'],'process.start':['args'],'shell.exec':[],
    'filesystem.read':['path'],'filesystem.list':['path'],'documents.read':['path']
  }[name]??[];
  const fields=Object.entries(schema.properties??{}).filter(([key,spec])=>key!=='operationId'&&spec.const===undefined);
  return {essential:fields.filter(([key])=>required.has(key)||common.includes(key)),advanced:fields.filter(([key])=>!required.has(key)&&!common.includes(key))};
}
export function readContinuation(source,properties={}) {
  if (!source?.truncated||typeof source.path!=='string'||!/^[a-f0-9]{64}$/.test(source.sourceSha256??'')||!Number.isSafeInteger(source.nextOffset)||source.nextOffset<0||!properties.expectedSha256||!properties.offset) return null;
  const character=source.nextCharacterOffset??0;
  if (!Number.isSafeInteger(character)||character<0||character&&!properties.characterOffset) return null;
  if (source.nextOffset<(source.offset??0)||source.nextOffset===(source.offset??0)&&character<=(source.characterOffset??0)) return null;
  return {path:source.path,expectedSha256:source.sourceSha256,offset:source.nextOffset,...(character?{characterOffset:character}:{})};
}
export function resultView(record) {
  const source=record.body?.result??record.body?.receipt?.result??record.body??{},state=responseState(record.body??{});
  const status=record.unknown||state.pending?'pending':state.failed||Number.isInteger(source.exitCode)&&source.exitCode!==0?'failed':'received';
  if (status==='pending') return {status,kind:'message',title:'Checking the outcome',text:'The reply is not confirmed yet. Check this request before repeating it.'};
  const error=source.error??record.body?.error;
  if (error) return {status:'failed',kind:'message',title:'This action did not complete',text:String(error.message??error.code??'The computer could not complete the request.')};
  if (record.tool==='filesystem.read'&&source.encoding!=='base64'&&(typeof source.text==='string'||typeof source.content==='string')) return {
    status,kind:'text',title:'File preview',text:source.text??source.content,path:source.path,partial:!!source.truncated,decodingLossy:!!source.decodingLossy,emptyMessage:source.sourceSize===0?'This file is empty.':'There is no text in this preview.'
  };
  if (/^(shell|process|terminal)\./.test(record.tool)&&(typeof source.rendered==='string'||Array.isArray(source.lines))) return {
    status,kind:'command',title:Number.isInteger(source.exitCode)?'Command exited with code '+source.exitCode:source.status==='running'?'Command is running':'Command output',
    text:source.rendered??source.lines.map(x=>x.text??'').join('\n'),partial:!!source.truncated||!!source.outputCapture?.streams?.stdout?.truncated||!!source.outputCapture?.streams?.stderr?.truncated,emptyMessage:'This command returned no output.'
  };
  if (record.tool==='documents.read'&&typeof source.text==='string') return {status,kind:'text',title:'Document preview',text:source.text,partial:!!source.truncated,emptyMessage:'No document text was returned.'};
  return {status,kind:'message',title:status==='failed'?'Action needs attention':'Response received',text:'Your computer returned a response. Open the details to inspect the full result.'};
}
