export function acceptBrowserStatus(current,next){return !current||next.leaseEpoch>=current.leaseEpoch?next:current;}
export function liveBrowserView({socketOpen,session,frame,lastFrameAt},now=Date.now()){return !!(socketOpen&&session?.state==='ready'&&frame&&Number.isFinite(lastFrameAt)&&lastFrameAt<=now&&now-lastFrameAt<5000);}
export function browserReplyMatches({requestGeneration,currentGeneration,selectedExecutor,metadata}){return !!(metadata&&requestGeneration===currentGeneration&&selectedExecutor===metadata.execution+':'+metadata.deviceId);}
// Host updates are partial. A height must replace an earlier maxHeight (and
// vice versa), while an inset-only update must retain the other edges.
export function mergeBrowserHostContext(current={},patch={}){
 const next={...current,...patch};
 const modeChanged=['inline','fullscreen','pip'].includes(patch.displayMode)&&patch.displayMode!==current.displayMode;
 if(modeChanged){if(!patch.containerDimensions)delete next.containerDimensions;if(!patch.safeAreaInsets)delete next.safeAreaInsets;}
 if(patch.safeAreaInsets)next.safeAreaInsets={...(modeChanged?{}:current.safeAreaInsets),...patch.safeAreaInsets};
 if(patch.containerDimensions){const value={...(modeChanged?{}:current.containerDimensions),...patch.containerDimensions};for(const [fixed,max]of [['height','maxHeight'],['width','maxWidth']]){if(fixed in patch.containerDimensions)delete value[max];else if(max in patch.containerDimensions)delete value[fixed];}next.containerDimensions=value;}
 return next;
}
export function browserPanelGeometry(context,{width=1024,height=768,embedded=false,expanded=false,visualHeight}={}){
 const valid=value=>Number.isFinite(value)&&value>=0&&value<=16384;
 height=valid(height)&&height>0?height:768;
 const sizes=[height],dimensions=context.containerDimensions??{};
 for(const value of [dimensions.height,dimensions.maxHeight])if(valid(value)&&value>0)sizes.push(value);
 // An iframe's VisualViewport does not describe the host keyboard/composer.
 if(!embedded&&valid(visualHeight)&&visualHeight>0)sizes.push(visualHeight);
 const mobile=context.platform==='mobile'||width<=640,protectedHost=embedded&&expanded;
 const fallback=protectedHost?{top:mobile?56:0,right:0,bottom:mobile?104:84,left:0}:{top:0,right:0,bottom:0,left:0};
 const insets=Object.fromEntries(Object.entries(fallback).map(([edge,value])=>[edge,protectedHost&&valid(context.safeAreaInsets?.[edge])?context.safeAreaInsets[edge]:value]));
 return {height:Math.min(...sizes),...insets};
}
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
