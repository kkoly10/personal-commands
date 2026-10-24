export function acceptBrowserStatus(current,next){return !current||next.leaseEpoch>=current.leaseEpoch?next:current;}
export function liveBrowserView({socketOpen,session,frame,lastFrameAt},now=Date.now()){return !!(socketOpen&&session?.state==='ready'&&frame&&Number.isFinite(lastFrameAt)&&lastFrameAt<=now&&now-lastFrameAt<5000);}
export function browserReplyMatches({requestGeneration,currentGeneration,selectedExecutor,metadata}){return !!(metadata&&requestGeneration===currentGeneration&&selectedExecutor===metadata.execution+':'+metadata.deviceId);}
// Remote keys do not carry modifiers. Keep host shortcuts and Shift+Tab local,
// so keyboard users can always leave the canvas/text relay controls.
export function browserKeyInput(event,{textField=false}={}){
 if(event.isComposing||event.ctrlKey||event.metaKey||event.altKey||event.key==='Tab'&&event.shiftKey)return null;
 const keys=textField?['Enter','Tab','Escape','Backspace']:['Enter','Tab','Escape','Backspace','ArrowUp','ArrowDown'];
 if(keys.includes(event.key))return {kind:'key',key:event.key};
 return !textField&&event.key?.length===1?{kind:'text',text:event.key}:null;
}
