// Developer asset pipeline: real, already-reviewed UI captures -> silent MP4.
// Uses the Mac's Chrome MediaRecorder. Does not launch FFmpeg or record the
// owner's desktop, browser profile, credentials, microphone or other apps.
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';

if(process.platform!=='darwin')throw Error('This pipeline must actually run on the Mac.');
const count=Number(process.argv[2]);if(!Number.isInteger(count)||count<1||count>32)throw Error('Supply the exact owned input-part count.');
const root=process.cwd(),parts=[];for(let i=0;i<count;i++)parts.push(await fs.readFile(path.join(root,'input-'+String(i).padStart(3,'0')+'.json'),'utf8'));
const input=JSON.parse(parts.join(''));if(input.version!==1||input.width!==1280||input.height!==800||!Array.isArray(input.frames)||input.frames.length<2||input.frames.length>20)throw Error('Invalid reviewed frame package.');
const seconds=input.frames.reduce((n,f)=>n+f.seconds,0);if(seconds>45||input.frames.some(f=>typeof f.data!=='string'||f.data.length>500000||!Number.isFinite(f.seconds)||f.seconds<0.1||f.seconds>10||f.mimeType!=='image/jpeg'))throw Error('Frames exceed the bounded media job.');
for(const frame of input.frames)if(createHash('sha256').update(Buffer.from(frame.data,'base64')).digest('hex')!==frame.sourceSha256)throw Error('A reviewed frame changed during transfer.');
const helper=process.env.PC_MEDIA_BROWSER_HELPER??fileURLToPath(new URL('../../../agent/src/browser/chromium.mjs',import.meta.url));
const {launchChromium}=await import(pathToFileURL(helper).href);
const owned=await fs.mkdtemp(path.join(root,'encoding-owned-'));let browser,server,origin,completed,failed,playback;
const output=path.join(root,'files-walkthrough.mp4');let encodingBytes;
const page=`<!doctype html><html><body><canvas width="1280" height="800"></canvas><script>
(async()=>{try{const input=await(await fetch('/frames')).json(),canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d');const images=[];for(const frame of input.frames){const image=new Image();image.src='data:'+frame.mimeType+';base64,'+frame.data;await image.decode();images.push(image);}let current=images[0];ctx.drawImage(current,0,0);const track=canvas.captureStream(0),videoTrack=track.getVideoTracks()[0],mime=['video/mp4;codecs=avc1.42001f','video/mp4'].find(type=>MediaRecorder.isTypeSupported(type));if(!mime)throw Error('MP4 recording is unavailable');const chunks=[],recorder=new MediaRecorder(track,{mimeType:mime,videoBitsPerSecond:900000});const stop=new Promise((resolve,reject)=>{recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};recorder.onerror=e=>reject(Error(e.error?.message??'Recording failed'));recorder.onstop=resolve;});recorder.start(500);const timer=setInterval(()=>{ctx.drawImage(current,0,0);videoTrack.requestFrame();},1000/15);try{for(let i=0;i<images.length;i++){current=images[i];ctx.drawImage(current,0,0);videoTrack.requestFrame();await new Promise(r=>setTimeout(r,input.frames[i].seconds*1000));}}finally{clearInterval(timer);recorder.stop();videoTrack.stop();}await stop;const blob=new Blob(chunks,{type:recorder.mimeType});const sent=await fetch('/encoded',{method:'POST',body:blob});if(!sent.ok)throw Error('Video was not saved');await fetch('/state',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({mimeType:recorder.mimeType,bytes:blob.size,width:canvas.width,height:canvas.height,nominalSeconds:${seconds}})});}catch(error){await fetch('/failure',{method:'POST',body:error.message});}})();
</script></body></html>`;
const verify=`<!doctype html><html><body><video src="/video.mp4" muted preload="auto"></video><script>const video=document.querySelector('video');video.onloadeddata=async()=>{try{if(!Number.isFinite(video.duration)||video.duration<=0)throw Error('Video duration was not resolved');const result={duration:video.duration,width:video.videoWidth,height:video.videoHeight,readyState:video.readyState};video.currentTime=Math.max(0,video.duration-0.6);video.onseeked=async()=>{result.seekTime=video.currentTime;const canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;canvas.getContext('2d').drawImage(video,0,0);await fetch('/decoded',{method:'POST',body:await new Promise(r=>canvas.toBlob(r,'image/jpeg',0.85))});await fetch('/playback',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(result)});};}catch(error){await fetch('/failure',{method:'POST',body:error.message});}};video.onerror=()=>fetch('/failure',{method:'POST',body:'Native MP4 decode failed'});</script></body></html>`;
const readBody=async req=>{const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>5*1024*1024)throw Error('Media job output exceeded 5 MB');chunks.push(chunk);}return Buffer.concat(chunks);};
try{
 server=http.createServer(async(req,res)=>{try{
   if(req.headers.host!==new URL(origin).host){res.writeHead(403);res.end();return;}
   if(req.method==='GET'&&req.url==='/'){res.writeHead(200,{'content-type':'text/html'});res.end(page);return;}
   if(req.method==='GET'&&req.url==='/frames'){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(input));return;}
   if(req.method==='GET'&&req.url==='/verify'){res.writeHead(200,{'content-type':'text/html'});res.end(verify);return;}
   if(req.method==='GET'&&req.url==='/video.mp4'){
     const bytes=encodingBytes,m=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/),start=m?Number(m[1]):0,end=m&&m[2]?Math.min(Number(m[2]),bytes.length-1):bytes.length-1;
     if(start>=bytes.length||end<start){res.writeHead(416,{'content-range':'bytes */'+bytes.length});res.end();return;}
     res.writeHead(m?206:200,{'content-type':'video/mp4','content-length':end-start+1,'accept-ranges':'bytes',...(m?{'content-range':`bytes ${start}-${end}/${bytes.length}`}:{})});res.end(bytes.subarray(start,end+1));return;
   }
   if(req.method==='POST'&&req.url==='/encoded'){encodingBytes=await readBody(req);if(encodingBytes.length<1000||encodingBytes.subarray(4,8).toString()!=='ftyp'||!encodingBytes.includes(Buffer.from('avc1')))throw Error('Output is not the expected AVC MP4');await fs.writeFile(output,encodingBytes,{flag:'wx'});res.end('saved');return;}
   if(req.method==='POST'&&req.url==='/state'){completed=JSON.parse((await readBody(req)).toString());res.end();return;}
   if(req.method==='POST'&&req.url==='/failure'){failed=(await readBody(req)).toString();res.end();return;}
   if(req.method==='POST'&&req.url==='/decoded'){await fs.writeFile(path.join(root,'decoded-last-frame.jpg'),await readBody(req));res.end();return;}
   if(req.method==='POST'&&req.url==='/playback'){playback=JSON.parse((await readBody(req)).toString());res.end();return;}
   res.writeHead(404);res.end();
 }catch(error){failed=error.message;res.writeHead(400);res.end('Media job failed');}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin='http://127.0.0.1:'+server.address().port;
 browser=await launchChromium({directory:owned,headless:true,width:1280,height:800});
 const target=(await browser.connection.send('Target.getTargets')).targetInfos.find(x=>x.type==='page'),session=(await browser.connection.send('Target.attachToTarget',{targetId:target.targetId,flatten:true})).sessionId;
 await browser.connection.send('Page.enable',{},session);await browser.connection.send('Page.navigate',{url:origin+'/'},session);
 for(let i=0;i<500&&!completed&&!failed;i++)await delay(100);if(failed||!completed)throw Error(failed??'Recording timed out');
 await browser.connection.send('Page.navigate',{url:origin+'/verify'},session);for(let i=0;i<150&&!playback&&!failed;i++)await delay(100);if(failed||!playback)throw Error(failed??'Native playback timed out');
 if(playback.width!==1280||playback.height!==800||Math.abs(playback.duration-seconds)>1)throw Error('Decoded video geometry or duration does not match the reviewed frames');
 const report={at:new Date().toISOString(),platform:process.platform,node:process.version,encoder:'Existing Google Chrome MediaRecorder, AVC/H.264 MP4',source:'Actual Personal Commands browser captures; owned sample files only; edited holds and cuts',frameCount:input.frames.length,frames:input.frames.map(({name,sourceSha256,seconds,caption})=>({name,sourceSha256,seconds,caption})),...completed,playback,sha256:createHash('sha256').update(encodingBytes).digest('hex'),output,additionalMediaExecutablesLaunched:[],ffmpegLaunched:false};
 await fs.writeFile(path.join(root,'media-encoding.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally{await browser?.close();if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}const exact=path.resolve(owned);if(exact.startsWith(root+path.sep)&&path.basename(exact).startsWith('encoding-owned-'))await fs.rm(exact,{recursive:true,force:true});}
