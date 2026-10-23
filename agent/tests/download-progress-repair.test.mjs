import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import http from 'node:http';import path from 'node:path';import {gzipSync} from 'node:zlib';import {createHash} from 'node:crypto';
import {DownloadManager} from '../src/download-manager.mjs';import {tempConfig} from './helpers.mjs';
const pause=()=>new Promise(r=>setTimeout(r,10));
for(const mode of ['gzip','identity','gzip-over-limit'])test('download size describes saved bytes: '+mode,async t=>{
 const c=await tempConfig({allowInsecureHttpDownloads:true,quarantineDownloads:false,maxDownloadBytes:8192}),body=Buffer.from('Cotonou 🧪 '.repeat(mode==='gzip-over-limit'?1000:200)),wire=mode==='identity'?body:gzipSync(body);let finish;
 const server=http.createServer((req,res)=>{res.writeHead(200,{'content-type':'text/plain','content-length':wire.length,...(mode==='identity'?{}:{'content-encoding':'gzip'})});res.write(wire.subarray(0,Math.floor(wire.length/2)));finish=()=>res.end(wire.subarray(Math.floor(wire.length/2)));});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{finish?.();server.closeAllConnections();await new Promise(r=>server.close(r));await fs.rm(c.__root,{recursive:true,force:true});});
 const m=new DownloadManager(c),destination=path.join(c.__root,'owned.txt'),r=await m.start({url:'http://127.0.0.1:'+server.address().port,destination,maxBytes:8192});let s;
 for(let i=0;i<300;i++){s=await m.status({id:r.id});if(s.contentType)break;await pause();}assert.equal(s.status,'running');assert.equal(s.totalBytes,mode==='identity'?body.length:null);finish();
 for(let i=0;i<300;i++){s=await m.status({id:r.id});if(s.status!=='running')break;await pause();}
 if(mode==='gzip-over-limit'){assert.equal(s.status,'failed');assert.equal(s.error.code,'DOWNLOAD_TOO_LARGE');assert.equal(await fs.stat(destination).catch(()=>null),null);return;}
 assert.equal(s.status,'completed');assert.equal(s.bytesReceived,body.length);assert.equal(s.totalBytes,body.length);assert.equal(s.declaredContentLength,wire.length);assert.equal(s.totalBytesBasis,'DECODED_BODY_BYTES');assert.equal(s.sha256,createHash('sha256').update(body).digest('hex'));assert.deepEqual(await fs.readFile(destination),body);const historical=await new DownloadManager(c).status({id:r.id});assert.equal(historical.totalBytes,body.length);assert.equal(historical.totalBytesBasis,'DECODED_BODY_BYTES');
});
