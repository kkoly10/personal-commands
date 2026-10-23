import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {launchChromium} from './source/browser/chromium.mjs';
const origin='https://personal-commands-connection-k20fziunf-komlan-kouhikos-projects.vercel.app', root=process.cwd();
const owned=await fs.mkdtemp(path.join(root,'hosted-media-owned-'));let browser;
try {
 const bytes=Buffer.from(await (await fetch(origin+'/media/files-walkthrough.mp4')).arrayBuffer());
 const sha256=createHash('sha256').update(bytes).digest('hex');
 if(sha256!=='4dd10a345cbfbc10354018b3aa7289a1b12671d82d4c300a1eadddec8a5b57f0')throw Error('Hosted media changed');
 browser=await launchChromium({directory:owned,headless:true,width:1280,height:800});
 const target=(await browser.connection.send('Target.getTargets')).targetInfos.find(x=>x.type==='page');
 const {sessionId}=await browser.connection.send('Target.attachToTarget',{targetId:target.targetId,flatten:true});
 await browser.connection.send('Page.enable',{},sessionId);
 await browser.connection.send('Page.navigate',{url:origin+'/'},sessionId);
 let found=false;for(let i=0;i<150&&!found;i++){const r=await browser.connection.send('Runtime.evaluate',{expression:"Boolean(document.querySelector('video'))",returnByValue:true},sessionId);found=r.result.value===true;if(!found)await new Promise(r=>setTimeout(r,100));}
 if(!found)throw Error('Public player was not loaded');
 const r=await browser.connection.send('Runtime.evaluate',{expression:`(async()=>{
 const v=document.querySelector('video');v.muted=true;v.load();
 const waitFor=(name)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error(name+' timed out')),10000);v.addEventListener(name,()=>{clearTimeout(timer);resolve();},{once:true});v.addEventListener('error',()=>{clearTimeout(timer);reject(Error('Video decode failed'));},{once:true});});
 if(v.readyState<2)await waitFor('loadeddata');await v.play();const started=performance.now();while(v.currentTime<0.25&&performance.now()-started<10000)await new Promise(r=>setTimeout(r,100));if(v.currentTime<0.25)throw Error('Video did not advance within ten seconds');v.pause();const advanced=v.currentTime;
 const end=waitFor('seeked');v.currentTime=Math.max(0,v.duration-.6);await end;
 return {duration:v.duration,width:v.videoWidth,height:v.videoHeight,readyState:v.readyState,advanced,seekTime:v.currentTime,mediaError:v.error?.message??null};
 })()`,awaitPromise:true,returnByValue:true,userGesture:true},sessionId);
 if(r.exceptionDetails)throw Error(r.exceptionDetails.text);
 const playback=r.result.value;console.log(JSON.stringify({diagnostic:r}));if(!playback||playback.width!==1280||playback.height!==800||playback.advanced<=0||playback.seekTime<14)throw Error('Actual hosted playback was incomplete: '+JSON.stringify(playback));
 const report={at:new Date().toISOString(),platform:process.platform,origin,sourceCommit:'741d1b1b67b322791c5305cac0cce6ba09b3abc6',bytes:bytes.length,sha256,playback,qualification:'Actual Mac Chrome hosted video decode, time advancement and seek; not Safari or physical phone qualification'};
 await fs.writeFile('hosted-media-mac.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally {await browser?.close();const exact=path.resolve(owned);if(exact.startsWith(root+path.sep)&&path.basename(exact).startsWith('hosted-media-owned-'))await fs.rm(exact,{recursive:true,force:true});}
