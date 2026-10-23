import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';
import {tempConfig} from './helpers.mjs';import {captureImageResult} from '../src/tools/screen-preview.mjs';
import {desktopControlLimits} from '../src/desktop-control-limits.mjs';
test('oversized Retina capture returns bounded preview and preserves the original file',async()=>{
 const c=await tempConfig(),target=path.join(c.__root,'capture.png'),original=Buffer.alloc(3000,7),preview=Buffer.from('synthetic JPEG fixture');let conversions=0;
 try{await fs.writeFile(target,original);const result=await captureImageResult(target,{returnBase64:true,maxReadBytes:1000,run:async(exe,args)=>{conversions++;assert.equal(exe,'/usr/bin/sips');assert.equal(args.at(-3),target);await fs.writeFile(args.at(-1),preview);}});
  assert.equal(result.preview,true);assert.equal(result.mimeType,'image/jpeg');assert.equal(result.captureMimeType,'image/png');assert.deepEqual(Buffer.from(result.data,'base64'),preview);assert.deepEqual(await fs.readFile(target),original);assert.equal(conversions,1);assert.deepEqual((await fs.readdir(c.__root)).filter(x=>x.startsWith('.pc-preview-')),[]);
 }finally{await fs.rm(c.__root,{recursive:true,force:true});}
});
test('small image and path-only capture do not invoke conversions',async()=>{
 const c=await tempConfig(),target=path.join(c.__root,'capture.png');try{await fs.writeFile(target,'fixture');const options={maxReadBytes:1000,run:async()=>{throw Error('unexpected conversion');}};
  assert.equal((await captureImageResult(target,options)).data,undefined);const result=await captureImageResult(target,{...options,returnBase64:true});assert.equal(result.preview,false);assert.equal(result.mimeType,'image/png');assert.equal(Buffer.from(result.data,'base64').toString(),'fixture');
 }finally{await fs.rm(c.__root,{recursive:true,force:true});}
});
test('preview attempts and failures stay bounded and remove only their temporary file',async()=>{
 const c=await tempConfig(),target=path.join(c.__root,'capture.png');try{await fs.writeFile(target,Buffer.alloc(3000));let calls=0;await assert.rejects(captureImageResult(target,{returnBase64:true,maxReadBytes:1000,run:async(exe,args)=>{calls++;await fs.writeFile(args.at(-1),Buffer.alloc(2000));}}),{code:'SCREEN_PREVIEW_TOO_LARGE'});assert.equal(calls,4);assert.equal((await fs.stat(target)).size,3000);assert.deepEqual((await fs.readdir(c.__root)).filter(x=>x.startsWith('.pc-preview-')),[]);
  await assert.rejects(captureImageResult(target,{returnBase64:true,maxReadBytes:1000,run:async()=>{throw Error('converter unavailable');}}),/converter unavailable/);
 }finally{await fs.rm(c.__root,{recursive:true,force:true});}
});
test('Full mode diagnostics truthfully retain disabled controls and unprobed OS permissions',()=>{
 const c={mode:'full',enableUiAutomation:true,allowCoordinateClicks:false,enableScreenCapture:true,maxReadBytes:2*1024*1024};const result=desktopControlLimits(c);
 assert.equal(result.mouseFallback.enabled,false);assert.equal(result.mouseFallback.reasonCode,'COORDINATE_CLICK_DISABLED');assert.equal(result.screenCapture.osPermission,'NOT_PROBED_BY_HEALTH');assert.equal(result.systemDialogs.allSystemScreensSupported,false);
 assert.equal(desktopControlLimits({...c,allowCoordinateClicks:true}).mouseFallback.enabled,true);
});

test('a platform preview backend preserves original bytes and declares its own pixel geometry',async()=>{
 const c=await tempConfig(),target=path.join(c.__root,'capture.png'),original=Buffer.alloc(3000,5);let calls=0;
 try{await fs.writeFile(target,original);const result=await captureImageResult(target,{returnBase64:true,maxReadBytes:1000,
  renderPreview:async({source,destination,maximumDimension})=>{calls++;assert.equal(source,target);assert.equal(maximumDimension,1800);await fs.writeFile(destination,'owned JPEG');return {width:900,height:600};},
  previewMetadata:g=>({coordinateSpace:'preview_pixels_not_physical_screen_pixels',previewWidth:g.width,previewHeight:g.height,desktopOrigin:{x:-1920,y:0},previewToDesktop:{scaleX:2,scaleY:2}})});
  assert.equal(calls,1);assert.equal(result.coordinateSpace,'preview_pixels_not_physical_screen_pixels');assert.deepEqual(result.desktopOrigin,{x:-1920,y:0});assert.equal(result.previewWidth,900);assert.equal(result.previewHeight,600);assert.deepEqual(await fs.readFile(target),original);
  assert.equal((await fs.readdir(c.__root)).filter(n=>n.startsWith('.pc-preview-')).length,0);
 }finally{await fs.rm(c.__root,{recursive:true,force:true});}
});
