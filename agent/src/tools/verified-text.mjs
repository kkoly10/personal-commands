import {AgentError} from '../errors.mjs';
const fail=code=>{throw new AgentError('The named field value was not confirmed. Inspect the current window before another edit.',code);};
function field(snapshot,args){
 const matches=(snapshot.elements??[]).filter(e=>e.role===(args.role??'AXTextField')&&(!args.name||[e.name,e.description,e.identifier,e.placeholder].includes(args.name)));
 if(matches.length!==1)fail(matches.length?'CONTROL_AMBIGUOUS':'CONTROL_MISSING');
 return matches[0];
}
function sameWindow(a,b){
 if(a.pid!==b.pid||a.app!==b.app)return false;
 const id=x=>x.elements?.find(e=>e.role==='AXWindow')?.identifier;
 return id(a)&&id(b)?id(a)===id(b):a.window===b.window;
}
export async function setVerifiedText(args,invoke,pause=ms=>new Promise(r=>setTimeout(r,ms))){
 const target={app:args.expectedApp,...(args.expectedWindow?{expectedWindow:args.expectedWindow}:{}),killSwitchFile:args.killSwitchFile};
 const read=()=>invoke({...target,action:'snapshot',maxElements:1000,includeValues:true});
 const before=await read();field(before,args);
 // Safari can ACK an AX value change on an unfocused web input without
 // applying it. Focus the unique named field once before the single write.
 await invoke({...args,...target,role:args.role??'AXTextField',action:'focus'});
 const focused=await read();if(!sameWindow(before,focused))fail('TEXT_TARGET_CHANGED');field(focused,args);
 const result=await invoke({...args,...target,role:args.role??'AXTextField',action:'set_text'});
 for(let i=0;i<4;i++){
  const after=await read();if(!sameWindow(before,after))fail('TEXT_TARGET_CHANGED');
  if(field(after,args).value===args.text)return {...result,valueVerified:true,effectVerification:'NAMED_FIELD_VALUE_READBACK',observedAt:new Date().toISOString()};
  if(i<3)await pause(50);
 }
 fail('TEXT_VALUE_NOT_CONFIRMED');
}
