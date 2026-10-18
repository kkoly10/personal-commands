import fs from 'node:fs/promises';
import path from 'node:path';
import {tempConfig} from '../tests/helpers.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {windowsProviders} from '../src/platform/windows.mjs';
if(process.platform!=='win32')throw Error('Windows required');
const config=await tempConfig({enableScreenCapture:true,maxReadBytes:8*1024*1024});
const runtime=await new AgentRuntime(config,{capabilityProviders:windowsProviders(config)}).init();
try{
 const capture=await runtime.call('screen.capture',{path:path.join(config.__root,'capture.png'),returnBase64:true});
 if(!capture.data||capture.width<100)throw Error('Screenshot acceptance failed');
 const fixture=path.join(config.__root,'fixture.txt');await runtime.call('filesystem.write',{path:fixture,content:'Personal Commands Windows acceptance'});
 const read=await runtime.call('filesystem.read',{path:fixture});
 const processResult=await runtime.call('process.exec',{executable:process.execPath,args:['-e','console.log(process.platform)'],cwd:config.__root});
 await fs.writeFile(path.join(config.stateDir,'PRIVATE_HUMAN'),'local acceptance');
 let privateCode;try{await runtime.call('screen.capture',{path:path.join(config.__root,'private.png')});}catch(e){privateCode=e.code;}
 if(privateCode!=='PRIVATE_HUMAN_ACTIVE')throw Error('Privacy acceptance failed');
 console.log(JSON.stringify({platform:process.platform,screen:{width:capture.width,height:capture.height,bytes:capture.bytes},fileRoundTrip:read.content==='Personal Commands Windows acceptance',processExit:processResult.exitCode,processOutput:processResult.rendered,privateHuman:privateCode,capabilities:runtime.listTools().filter(t=>t.availability.supported).map(t=>t.name)}));
}finally{await runtime.close();await fs.rm(config.__root,{recursive:true,force:true});}
