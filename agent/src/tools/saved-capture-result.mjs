import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {AgentError} from '../errors.mjs';

// This does not transform an image or launch a helper. A successful native
// capture remains successful when its original PNG cannot fit inline. Reuse
// the existing digest-bound filesystem reader rather than recapture/retry.
export async function savedCaptureResult(target,{returnBase64=false,maxReadBytes,width,height}={}){
 if(!Number.isSafeInteger(maxReadBytes)||maxReadBytes<1)throw new AgentError('Invalid capture byte limit.','CAPTURE_INLINE_LIMIT_INVALID');
 const before=await fs.lstat(target);
 if(!before.isFile()||before.isSymbolicLink()||before.size<1)throw new AgentError('Native capture did not produce a regular nonempty file.','CAPTURE_OUTPUT_INVALID');
 const handle=await fs.open(target,'r');
 try{
  const opened=await handle.stat();
  const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeMs===b.mtimeMs;
  if(!same(before,opened))throw new AgentError('Capture changed before readback.','CAPTURE_OUTPUT_CHANGED');
  const inline=returnBase64&&opened.size<=maxReadBytes,chunks=[],digest=createHash('sha256');let size=0;
  for await(const chunk of handle.createReadStream({start:0,autoClose:false})){size+=chunk.length;if(size>opened.size)throw new AgentError('Capture grew during readback.','CAPTURE_OUTPUT_CHANGED');digest.update(chunk);if(inline)chunks.push(chunk);}
  const after=await handle.stat(),current=await fs.lstat(target);
  if(size!==opened.size||!same(opened,after)||!same(after,current)||!current.isFile()||current.isSymbolicLink())throw new AgentError('Capture changed during readback.','CAPTURE_OUTPUT_CHANGED');
  const sha256=digest.digest('hex'),result={path:target,bytes:size,sha256,mimeType:'image/png',captureMimeType:'image/png',...(width===undefined?{}:{width}),...(height===undefined?{}:{height}),coordinateSpace:'physical_screen_pixels',inlineRequested:returnBase64===true,inlineAvailable:inline===true};
  if(inline)return {...result,data:Buffer.concat(chunks).toString('base64'),imageBytes:size,preview:false};
  return {...result,inlineReason:returnBase64?'CAPTURE_EXCEEDS_INLINE_LIMIT':'NOT_REQUESTED',...(returnBase64?{continuation:{tool:'filesystem.read',args:{path:target,encoding:'base64',byteOffset:0,byteLength:Math.min(65536,maxReadBytes),expectedSha256:sha256}}}:{})};
 }finally{await handle.close();}
}
