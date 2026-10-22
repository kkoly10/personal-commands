import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {browserError} from './chromium.mjs';

const version=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join(':');

// A 64 KiB result must not first allocate the entire configured download limit
// (the existing native download setting can be several GiB). Keep hashing and
// file reads bounded; invalidate the cache when the actual file changes.
export async function readBrowserArtifact({file,offset=0,limit=32768,maxBytes,expectedSha256,cache={},fence=async()=>{}}){
  if(!(await fs.lstat(file)).isFile())throw browserError('BROWSER_ARTIFACT_INVALID');
  const handle=await fs.open(file,'r');
  try{
    const stat=await handle.stat({bigint:true}),total=Number(stat.size),identity=version(stat);
    if(!stat.isFile()||stat.size>BigInt(maxBytes))throw browserError('BROWSER_ARTIFACT_TOO_LARGE');
    let sha256=cache.version===identity?cache.sha256:undefined;
    if(!sha256){
      const digest=createHash('sha256'),buffer=Buffer.alloc(Math.min(total,1024*1024));
      for(let position=0;position<total;){
        await fence();const {bytesRead}=await handle.read(buffer,0,Math.min(buffer.length,total-position),position);
        if(bytesRead===0)throw browserError('BROWSER_ARTIFACT_CHANGED');digest.update(buffer.subarray(0,bytesRead));position+=bytesRead;
      }
      sha256=digest.digest('hex');
    }
    if(expectedSha256&&expectedSha256!==sha256)throw browserError('BROWSER_ARTIFACT_CHANGED');
    const start=Number.isInteger(offset)&&offset>=0&&offset<=total?offset:0,count=Number.isInteger(limit)&&limit>=1&&limit<=65536?limit:32768;
    const part=Buffer.alloc(Math.min(count,total-start));let received=0;
    while(received<part.length){await fence();const {bytesRead}=await handle.read(part,received,part.length-received,start+received);if(bytesRead===0)throw browserError('BROWSER_ARTIFACT_CHANGED');received+=bytesRead;}
    if(version(await handle.stat({bigint:true}))!==identity)throw browserError('BROWSER_ARTIFACT_CHANGED');
    await fence();cache.version=identity;cache.sha256=sha256;
    return {sha256,totalBytes:total,offset:start,nextOffset:start+part.length,complete:start+part.length===total,encoding:'base64',data:part.toString('base64')};
  }finally{await handle.close();}
}
