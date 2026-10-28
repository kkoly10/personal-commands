import {setTimeout as delay} from 'node:timers/promises';
import {performance} from 'node:perf_hooks';
import {browserError} from './chromium.mjs';

// Fixed, read-only code evaluated against the exact observed DOM node. Never
// reads page text/credentials, edits styles, removes overlays or calls click().
function inspectClickTarget(preferred) {
  if (!this.isConnected || this.ownerDocument !== document) return {state:'stale'};
  if (this.matches(':disabled') || this.closest('[aria-disabled="true"],[inert]')) return {state:'disabled'};
  const style=getComputedStyle(this);
  if (style.visibility==='hidden' || style.visibility==='collapse' || style.display==='none') return {state:'hidden'};
  const width=innerWidth,height=innerHeight,roots=[];
  let node=this;
  while(node.getRootNode()?.host){const root=node.getRootNode();roots.unshift(root);node=root.host;}
  const rects=Array.from(this.getClientRects()).slice(0,16).map(r=>({
    left:Math.max(0,r.left),top:Math.max(0,r.top),right:Math.min(width,r.right),bottom:Math.min(height,r.bottom)
  })).filter(r=>r.right-r.left>=1&&r.bottom-r.top>=1);
  if(!rects.length)return {state:'hidden'};
  const within=p=>Number.isFinite(p?.x)&&Number.isFinite(p?.y)&&rects.some(r=>p.x>r.left&&p.x<r.right&&p.y>r.top&&p.y<r.bottom);
  const hits=p=>{
    if(!within(p))return false;
    let hit=document.elementFromPoint(p.x,p.y);
    for(const root of roots){if(hit!==root.host)return false;hit=root.elementFromPoint(p.x,p.y);}
    return hit===this||this.contains(hit);
  };
  const points=[];if(preferred)points.push(preferred);
  for(const r of rects)for(const [xf,yf] of [[.5,.5],[.9,.5],[.1,.5],[.5,.9],[.5,.1],[.9,.9],[.9,.1],[.1,.9],[.1,.1]])points.push({x:r.left+(r.right-r.left)*xf,y:r.top+(r.bottom-r.top)*yf});
  const point=points.find(hits),geometry=rects.flatMap(r=>[r.left,r.top,r.right,r.bottom]);
  return point?{state:'ready',point,geometry}:{state:'obscured',geometry};
}
export const clickTargetInspectionSource=inspectClickTarget.toString();
const stable=(a,b)=>a?.length===b?.length&&a.every((v,i)=>Math.abs(v-b[i])<=.25);
const samePoint=(a,b)=>a&&b&&Math.abs(a.x-b.x)<=.25&&Math.abs(a.y-b.y)<=.25;

/** Wait only before dispatch. A pressed click is never retried. */
export async function verifiedBrowserClick(session,element,assertActive,save) {
  const overallDeadline=performance.now()+12000;let successfulGuardMs=0;
  // Authorization can legitimately take longer than DOM sampling. It remains
  // mandatory and bounded; only fulfilled guard time is excluded below.
  const bounded=async work=>{
    const remaining=overallDeadline-performance.now();
    if(remaining<=0)throw browserError('BROWSER_ACTIONABILITY_TIMEOUT');
    let timer;
    try{return await Promise.race([Promise.resolve().then(()=>{if(performance.now()>=overallDeadline)throw browserError('BROWSER_ACTIONABILITY_TIMEOUT');return work();}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(browserError('BROWSER_ACTIONABILITY_TIMEOUT')),remaining);})]);}
    finally{clearTimeout(timer);}
  };
  const binding={pageId:session.pageId,documentGeneration:session.documentGeneration,viewportGeneration:session.viewportGeneration};
  const guard=async()=>{
    const started=performance.now();await bounded(assertActive);successfulGuardMs+=performance.now()-started;
    if(session.pageId!==binding.pageId||session.documentGeneration!==binding.documentGeneration||session.viewportGeneration!==binding.viewportGeneration)throw browserError('BROWSER_OBSERVATION_STALE');
  };
  await guard();const {object}=await bounded(()=>session.send('DOM.resolveNode',element));
  if(!object?.objectId)throw browserError('BROWSER_ELEMENT_STALE');
  const probe=async point=>{
    await guard();let value;
    try{value=await bounded(()=>session.send('Runtime.callFunctionOn',{objectId:object.objectId,functionDeclaration:clickTargetInspectionSource,arguments:[{value:point??null}],returnByValue:true}));}
    catch(error){await guard();throw error;}
    await guard();
    if(value.exceptionDetails)throw browserError('BROWSER_ELEMENT_STALE');
    const result=value.result?.value;
    if(!result||!['ready','stale','disabled','hidden','obscured'].includes(result.state))throw browserError('BROWSER_ACTIONABILITY_INVALID');
    if(result.state==='stale')throw browserError('BROWSER_ELEMENT_STALE');
    if(result.state==='disabled')throw browserError('BROWSER_ELEMENT_DISABLED');
    return result;
  };
  try{
    await guard();
    const samplingStarted=performance.now(),guardBaseline=successfulGuardMs;let previous,hovered,last='obscured';
    const samplingElapsed=()=>performance.now()-samplingStarted-(successfulGuardMs-guardBaseline);
    for(let sample=0;sample<32&&samplingElapsed()<1500;sample++){
      const result=await probe(hovered);last=result.state;
      if(result.state==='ready'){
        const {point}=result;
        if(!Number.isFinite(point?.x)||!Number.isFinite(point?.y)||!Array.isArray(result.geometry)||result.geometry.length>64||!result.geometry.every(Number.isFinite))throw browserError('BROWSER_ACTIONABILITY_INVALID');
        if(!samePoint(hovered,point)){
          await guard();await bounded(()=>session.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x,y:point.y,button:'none',buttons:0}));await guard();
          hovered=point;previous=undefined;
        }else if(previous&&stable(previous.geometry,result.geometry)&&samePoint(previous.point,point)){
          // The durable held-input record can yield to page layout. Recheck
          // the actual hit target immediately afterwards and before pressing.
          session.held.add('left');await bounded(save);await guard();const final=await probe(point);
          if(final.state!=='ready'||!samePoint(final.point,point)||!stable(final.geometry,result.geometry)){
            session.held.delete('left');throw browserError(final.state==='obscured'?'BROWSER_ELEMENT_OBSCURED':'BROWSER_ELEMENT_UNSTABLE');
          }
          await guard();await bounded(()=>session.send('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button:'left',clickCount:1}));
          await guard();await bounded(()=>session.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y,button:'left',clickCount:1}));session.held.delete('left');return;
        }else previous=result;
      }else previous=undefined;
      await bounded(()=>delay(50));await guard();
    }
    throw browserError(last==='ready'?'BROWSER_ELEMENT_UNSTABLE':last==='hidden'?'BROWSER_ELEMENT_NOT_VISIBLE':'BROWSER_ELEMENT_OBSCURED');
  }finally{
    // Release the remote handle once without letting cleanup defeat the
    // actionability ceiling. Late completion cannot dispatch another click.
    let timer;try{await Promise.race([Promise.resolve().then(()=>session.send('Runtime.releaseObject',{objectId:object.objectId})).catch(()=>{}),new Promise(resolve=>{timer=setTimeout(resolve,1000);})]);}finally{clearTimeout(timer);}
  }
}
