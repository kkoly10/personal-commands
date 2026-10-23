import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import {createHash} from 'node:crypto';
import {tempConfig} from './helpers.mjs';import {AgentRuntime} from '../src/runtime.mjs';import {windowsProviders,windowsHelper} from '../src/platform/windows.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
function dimensions(b){
 if(b.subarray(1,4).toString()==='PNG')return {width:b.readUInt32BE(16),height:b.readUInt32BE(20)};
 assert.equal(b.readUInt16BE(0),0xffd8);let at=2;
 while(at+4<b.length){assert.equal(b[at],255);let marker=b[at+1];at+=2;if(marker===0xd9||marker===0xda)break;const length=b.readUInt16BE(at);if([0xc0,0xc1,0xc2].includes(marker))return {height:b.readUInt16BE(at+3),width:b.readUInt16BE(at+5)};at+=length;}
 throw Error('No independent JPEG dimensions');
}
test('native Windows desktop capture returns bounded actual pixels and preserves the original PNG',{skip:process.platform!=='win32',timeout:60000},async t=>{
 const c=await tempConfig({mode:'full',enableScreenCapture:true}),r=await new AgentRuntime(c,{capabilityProviders:windowsProviders(c)}).init();
 t.after(async()=>{await r.close();await fs.rm(c.__root,{recursive:true,force:true});});
 const target=path.join(c.__root,'capture.png'),result=await r.call('screen.capture',{path:target,returnBase64:true}),original=await fs.readFile(target),hash=sha(original),inline=Buffer.from(result.data,'base64'),observed=dimensions(inline);
 assert.equal(result.bytes,original.length);assert(inline.length<=Math.min(c.maxReadBytes,1048576));assert.equal(result.imageBytes,inline.length);
 if(result.preview){assert.equal(result.mimeType,'image/jpeg');assert.equal(result.coordinateSpace,'preview_pixels_not_physical_screen_pixels');assert.deepEqual(observed,{width:result.previewWidth,height:result.previewHeight});assert.equal(result.previewToDesktop.scaleX,result.width/observed.width);assert.equal(result.previewToDesktop.scaleY,result.height/observed.height);assert.deepEqual(result.desktopOrigin,{x:result.x,y:result.y});}
 else{assert.equal(result.mimeType,'image/png');assert.deepEqual(inline,original);}
 const smaller=path.join(c.__root,'smaller.jpg'),g=JSON.parse(await windowsHelper('capture',JSON.stringify({action:'preview',source:target,path:smaller,maximumDimension:800})));
 assert.deepEqual(dimensions(await fs.readFile(smaller)),g);assert(Math.max(g.width,g.height)<=800);assert.equal(sha(await fs.readFile(target)),hash);
 await assert.rejects(windowsHelper('capture',JSON.stringify({action:'preview',source:target,path:path.join(c.__root,'invalid.jpg'),maximumDimension:123})),{code:'WINDOWS_HELPER_FAILED'});
 assert.equal(sha(await fs.readFile(target)),hash);assert.equal((await fs.readdir(c.__root)).filter(n=>n.startsWith('.pc-preview-')).length,0);
});
