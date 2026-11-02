import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig} from './helpers.mjs';

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
for(const observed of [false,true,false,true,false,true]){
  const config=await tempConfig({allowInsecureHttpDownloads:true,quarantineDownloads:false}),runtime=await new AgentRuntime(config).init();
  let response,connected;const ready=new Promise(resolve=>{connected=resolve;});
  const server=http.createServer((_request,res)=>{response=res;res.writeHead(200,{'content-type':'application/octet-stream'});res.write('first');connected();});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const target=path.join(config.__root,'owned.bin'),job=await runtime.registry.downloadManager.start({url:`http://127.0.0.1:${server.address().port}/owned`,destination:target});
    await ready;if(observed)await runtime.updateReadinessSnapshot();else await pause(30);response.end('last');
    const deadline=Date.now()+5000;while(runtime.registry.downloadManager.jobs.get(job.id).status==='running'&&Date.now()<deadline)await pause(10);
    const result=runtime.registry.downloadManager.jobs.get(job.id),published=await fs.stat(target).then(()=>true,()=>false);
    process.stdout.write(JSON.stringify({observed,status:result.status,errorCode:result.error?.code??null,sha256Available:typeof result.sha256==='string',published})+'\n');
  }finally{response?.end();await new Promise(resolve=>server.close(resolve));await runtime.close();await fs.rm(config.__root,{recursive:true,force:true});}
}
