export function acceptBrowserStatus(current,next){return !current||next.leaseEpoch>=current.leaseEpoch?next:current;}
export function liveBrowserView({socketOpen,session,frame,lastFrameAt},now=Date.now()){return !!(socketOpen&&session?.state==='ready'&&frame&&Number.isFinite(lastFrameAt)&&lastFrameAt<=now&&now-lastFrameAt<5000);}
export function browserReplyMatches({requestGeneration,currentGeneration,selectedExecutor,metadata}){return !!(metadata&&requestGeneration===currentGeneration&&selectedExecutor===metadata.execution+':'+metadata.deviceId);}
// ChatGPT compatibility hosts may wrap the full MCP result in their canonical
// widget metadata. Never recover connection authority from model-visible text.
export function browserViewerEnvelope(value){
 const queue=[value];for(let depth=0;depth<3;depth++){
  const level=queue.splice(0);for(const item of level){if(!item||typeof item!=='object')continue;if(item._meta?.['pc/browser'])return item;for(const key of ['mcp_tool_result','call_tool_result','toolResponseMetadata'])if(item[key]&&typeof item[key]==='object')queue.push(item[key]);}
 }
 return value;
}
// An address bar accepts ordinary hostnames, not just already-qualified URLs.
// Keep explicit schemes intact so an unsupported scheme cannot become a host.
export function browserAddress(value){
 const raw=String(value??'').trim();
 const invalid=()=>Error('Enter a website address, such as google.com or https://example.com.');
 if(!raw||/[\s\u0000-\u001f\u007f\\]/.test(raw))throw invalid();
 const hostPort=/^(?:\[[a-f\d:.]+\]|[a-z\d.-]+):\d+(?:[/?#]|$)/i.test(raw);
 const explicit=/^[a-z][a-z\d+.-]*:/i.test(raw)&&!hostPort;
 let url;try{url=new URL(raw.startsWith('//')?'https:'+raw:explicit?raw:(/^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])(?::\d+)?(?:[/?#]|$)/i.test(raw)?'http://':'https://')+raw);}catch{throw invalid();}
 if(!['https:','http:'].includes(url.protocol))throw Error('Use a website address beginning with http:// or https://.');
 if(!url.hostname||url.username||url.password)throw invalid();
 return url.href;
}
// Remote keys do not carry modifiers. Keep host shortcuts and Shift+Tab local,
// so keyboard users can always leave the canvas/text relay controls.
export function browserKeyInput(event,{textField=false}={}){
 if(event.isComposing||event.ctrlKey||event.metaKey||event.altKey||event.key==='Tab'&&event.shiftKey)return null;
 const keys=textField?['Enter','Tab','Escape','Backspace']:['Enter','Tab','Escape','Backspace','ArrowUp','ArrowDown'];
 if(keys.includes(event.key))return {kind:'key',key:event.key};
 return !textField&&event.key?.length===1?{kind:'text',text:event.key}:null;
}
