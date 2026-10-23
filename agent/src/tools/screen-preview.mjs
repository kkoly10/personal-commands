import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {AgentError} from '../errors.mjs';

// The original PNG stays at the requested path. Only the model-facing preview
// is bounded; a Retina screenshot need not fail because its PNG exceeds 2 MiB.
export async function captureImageResult(target,{returnBase64=false,maxReadBytes,run,renderPreview,previewMetadata}){
 const original=await fs.stat(target),result={path:target,bytes:original.size,mimeType:'image/png',captureMimeType:'image/png'};
 if(!returnBase64)return result;
 const budget=Math.min(maxReadBytes,1024*1024);
 if(original.size<=budget)return {...result,data:(await fs.readFile(target)).toString('base64'),imageBytes:original.size,preview:false};
 const preview=path.join(path.dirname(target),'.pc-preview-'+randomUUID()+'.jpg');
 try{
  for(const maximumDimension of [1800,1200,800,400]){
   const geometry=renderPreview?await renderPreview({source:target,destination:preview,maximumDimension}):await run('/usr/bin/sips',['-Z',String(maximumDimension),'-s','format','jpeg','-s','formatOptions','65',target,'--out',preview],{timeoutMs:10000});
   const st=await fs.stat(preview);if(st.size>budget)continue;
   return {...result,mimeType:'image/jpeg',data:(await fs.readFile(preview)).toString('base64'),imageBytes:st.size,preview:true,previewMaximumDimension:maximumDimension,
    coordinateSpace:'preview_pixels_not_desktop_points',displayGeometryTool:'ui.system_dialogs',...(previewMetadata?previewMetadata(geometry):{})};
  }
  throw new AgentError('The capture was saved, but even the bounded preview exceeds the configured inline limit.','SCREEN_PREVIEW_TOO_LARGE');
 }finally{await fs.rm(preview,{force:true}).catch(()=>{});}
}
