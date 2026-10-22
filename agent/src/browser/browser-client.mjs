const $=id=>document.getElementById(id),canvas=$('screen'),context=canvas.getContext('2d');
let session,frame,busy=false,sequence=0,composing=false,stopped=false,inputTail=Promise.resolve();
const message=text=>{$('message').textContent=text;};
async function call(path,body){const r=await fetch('/api/'+path,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});const value=await r.json();if(!r.ok)throw Error(value.error?.code??'Connection unavailable');return value;}
function state(value){session=value;$('state').textContent=value.state==='ready'?'Connected':value.state.replaceAll('_',' ');$('url').value=value.url??$('url').value;const human=value.controller==='human';$('take').disabled=human;$('return').disabled=!human;$('text').disabled=!human;$('owner').textContent=human?'You have control':'Agent has control';}
async function refresh(){if(busy||stopped)return;busy=true;try{
  state(await call('status'));const response=await fetch('/api/frame');if(!response.ok)throw Error('Live view unavailable');
  const metadata=JSON.parse(response.headers.get('x-pc-frame')),blob=await response.blob(),image=await createImageBitmap(blob);
  canvas.width=metadata.width;canvas.height=metadata.height;context.drawImage(image,0,0,canvas.width,canvas.height);image.close();frame=metadata;
}catch(error){message(error.message);}finally{busy=false;}}
function input(event){if(session?.controller!=='human'||!frame)return;const metadata={...frame},leaseEpoch=session.leaseEpoch,deadline=Date.now()+4000;inputTail=inputTail.catch(()=>{}).then(async()=>{if(Date.now()>deadline||session.leaseEpoch!==leaseEpoch)return;await call('input',{protocolVersion:2,...metadata,leaseEpoch,sequence:++sequence,deadline,event});await refresh();}).catch(error=>message(error.message));}
$('take').onclick=async()=>{try{state(await call('control',{controller:'human',leaseEpoch:session.leaseEpoch}));sequence=0;message('Click the browser view or type below.');canvas.focus();await refresh();}catch(error){message(error.message);}};
$('return').onclick=async()=>{try{state(await call('control',{controller:'agent',leaseEpoch:session.leaseEpoch}));message('Control returned to the agent.');await refresh();}catch(error){message(error.message);}};
canvas.onclick=e=>{const r=canvas.getBoundingClientRect();input({kind:'click',x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height});};
canvas.onwheel=e=>{if(session?.controller==='human'){e.preventDefault();input({kind:'scroll',deltaY:Math.max(-10000,Math.min(10000,Math.round(e.deltaY)))});}};
canvas.onkeydown=e=>{if(['Enter','Tab','Escape','Backspace','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();input({kind:'key',key:e.key});}else if(e.key.length===1&&!e.ctrlKey&&!e.metaKey){e.preventDefault();input({kind:'text',text:e.key});}};
const flushText=()=>{const text=$('text').value;if(text){$('text').value='';input({kind:'text',text});}};
$('text').oncompositionstart=()=>{composing=true;};$('text').oncompositionend=()=>{composing=false;queueMicrotask(flushText);};
$('text').oninput=e=>{if(!composing&&!e.isComposing)flushText();};
$('text').onkeydown=e=>{if(['Enter','Tab','Escape','Backspace'].includes(e.key)){e.preventDefault();input({kind:'key',key:e.key});}};
$('address').onsubmit=async e=>{e.preventDefault();try{if(session?.controller!=='human'){state(await call('control',{controller:'human',leaseEpoch:session.leaseEpoch}));sequence=0;}message('Opening page…');input({kind:'navigate',url:$('url').value});}catch(error){message(error.message);}};
$('refresh').onclick=refresh;
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
window.addEventListener('pagehide',()=>{stopped=true;});
await refresh();message('Live browser ready. Take control whenever you need.');setInterval(()=>{if(!document.hidden)refresh();},500);
