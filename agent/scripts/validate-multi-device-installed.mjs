import fs from 'node:fs/promises';
import {rpc} from './mcp-client.mjs';
const invoke=async(name,args={})=>{
 const r=await rpc('tools/call',{name,arguments:args});
 const body=r.content?.filter(c=>c.type==='text').map(c=>JSON.parse(c.text));
 if(r.isError)throw Object.assign(Error(body?.at(-1)?.error?.message??'MCP error'),{code:body?.at(-1)?.error?.code});
 return {body,images:r.content.filter(c=>c.type==='image')};
};
const listed=(await invoke('devices.list')).body[0],windows=listed.devices.find(d=>d.platform==='win32'),mac=listed.devices.find(d=>d.local);
if(!windows||!mac)throw Error('Both device identities required.');
const call=(device,tool,args={})=>invoke('devices.call',{deviceId:device.id,tool,args});
const mode=process.argv[2]??'smoke';
if(mode==='private'||mode==='offline'){
 let code;try{await call(windows,'system.info');}catch(e){code=e.code;}
 const expected=mode==='private'?'PRIVATE_HUMAN_ACTIVE':'DEVICE_OFFLINE';
 // list() retains enrolled but offline devices; no command can be redirected.
 if(code!==expected)throw Error('Expected '+expected+', got '+code);
 console.log(JSON.stringify({mode,code,noFallback:true}));
}else{
 const local=(await call(mac,'system.info')).body.at(-1),remote=(await call(windows,'system.info')).body.at(-1);
 if(local.platform!=='darwin'||remote.platform!=='win32')throw Error('Device target mismatch');
 const dir='C:\\Users\\Komlan\\PersonalCommands\\acceptance',file=dir+'\\roundtrip.txt';
 await call(windows,'filesystem.mkdir',{path:dir});
 await call(windows,'filesystem.write',{path:file,content:'Personal Commands two-device acceptance',overwrite:true});
 const read=(await call(windows,'filesystem.read',{path:file})).body.at(-1);
 const proc=(await call(windows,'process.exec',{executable:'C:\\Program Files\\nodejs\\node.exe',args:['-e','console.log(process.platform)'],cwd:dir})).body.at(-1);
 const screenshot=await call(windows,'screen.capture',{path:'C:\\Users\\Komlan\\Pictures\\PersonalCommands-connection-test.png',returnBase64:true});
 const result={at:new Date().toISOString(),devices:[{id:mac.id,platform:local.platform,hostname:local.hostname},{id:windows.id,platform:remote.platform,hostname:remote.hostname}],fileRoundTrip:read.text==='Personal Commands two-device acceptance'||read.content==='Personal Commands two-device acceptance',processExit:proc.exitCode,processOutput:proc.rendered,screen:{...screenshot.body.at(-1),data:undefined},imageReturned:screenshot.images.length===1};
 if(!result.fileRoundTrip||proc.exitCode!==0||!result.imageReturned)throw Error('Remote smoke acceptance failed');
 await fs.writeFile('/tmp/pc-multi-device-live-smoke-20261018.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}
