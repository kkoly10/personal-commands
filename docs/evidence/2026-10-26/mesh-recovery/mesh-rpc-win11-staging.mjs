// Disposable Win11 staging proof. The Mesh operator password is read only
// into this process from Keychain and never printed or saved in evidence.
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {parseMeshRecoveryConfig} from '../../../../cloud/connection/src/mesh-recovery.mjs';
import {MeshRpcTransport,createMeshRpcService} from '../../../../cloud/connection/src/mesh-recovery-rpc.mjs';
import {content} from '../../../../cloud/connection/src/mcp.mjs';

const deviceId='cdd440c8-12f0-4ef0-9dfe-f021f012c8cf';
const nodeId='node//@hhH6TxA9STnmOonYvqtxSs6A3Xh6oryVmOBD7kFMbbiVmWG2RCfYQcm4I$rEGeU';
const groupId='mesh//NqiKAB8RzgNMV@QsqCtqi9B7bvvX2opCrsPo0jf0MDHcsT6A85QY20NdJ4plVdL8';
const master='t'.repeat(64); // synthetic staging credential, never used by an installed agent
const password=execFileSync('security',['find-generic-password','-s','kocre-meshcentral-recovery-relay','-a','pc-recovery-relay','-w'],{encoding:'utf8'}).trim();
const config=parseMeshRecoveryConfig(JSON.stringify({provider:'meshcentral',origin:'https://remote.kocreit.com',groupId,devices:{[deviceId]:{nodeId}}}));
const transport=new MeshRpcTransport({origin:config.origin,username:'pc-recovery-relay',password,timeoutMs:30000,listTimeoutMs:15000});
const service=createMeshRpcService({config,transport,master});
const requestId=randomUUID(),tool=process.argv[2]??'system.info';
if(tool==='owned-file-probe'){
 const path='C:\\Users\\Komlan\\AppData\\Local\\Temp\\komlan-agent-test-HHHmA3\\mesh-rpc-owned-'+requestId+'.txt';
 const marker='mesh-rpc-owned-'+requestId;
 const write=await service.call({deviceId,requestId,principal:'1'.repeat(64),tool:'filesystem.write',args:{path,content:marker,overwrite:false}});
 const read=await service.call({deviceId,requestId:randomUUID(),principal:'1'.repeat(64),tool:'filesystem.read',args:{path,encoding:'utf8'}});
 const value=read.result??{};
 process.stdout.write(JSON.stringify({tool,requestId,writeOutcome:write.effectOutcome,writeError:write.error?.code??write.result?.error?.code??null,
  readOutcome:read.effectOutcome,readError:read.error?.code??read.result?.error?.code??null,readbackMatches:value.content===marker||value.text===marker,
  writeVerified:write.targetReplyVerified===true,readVerified:read.targetReplyVerified===true})+'\n');
 process.exit(0);
}
if(tool==='owned-ui-open'){
 const path='C:\\Users\\Komlan\\AppData\\Local\\Temp\\komlan-agent-test-HHHmA3\\mesh-ui-owned-'+requestId+'.txt';
 const write=await service.call({deviceId,requestId,principal:'1'.repeat(64),tool:'filesystem.write',args:{path,content:'Owned Mesh UI test '+requestId,overwrite:false}});
 if(write.error||write.result?.error)throw Error('owned file was not created');
 const opened=await service.call({deviceId,requestId:randomUUID(),principal:'1'.repeat(64),tool:'app.open_path',args:{path}});
 await new Promise(resolve=>setTimeout(resolve,700));
 const snapshot=await service.call({deviceId,requestId:randomUUID(),principal:'1'.repeat(64),tool:'ui.snapshot',args:{expectedApp:'Notepad.exe',maxElements:100,includeValues:false}});
 const value=snapshot.result??{};
 process.stdout.write(JSON.stringify({tool,requestId,file:path,openOutcome:opened.effectOutcome,openError:opened.error?.code??opened.result?.error?.code??null,
  snapshotOutcome:snapshot.effectOutcome,snapshotError:snapshot.error?.code??value.error?.code??null,app:value.app??null,pid:value.pid??null,
  window:value.window??null,windowNumber:value.windowNumber??null,elements:Array.isArray(value.elements)?value.elements.map(e=>({elementId:e.elementId,role:e.role,name:e.name,secureInput:e.secureInput})).slice(0,30):null})+'\n');
 process.exit(0);
}
if(tool==='owned-ui-act'){
 const expectedWindow='mesh-ui-owned-e9f28f39-6347-44c9-b12a-bbaf97957a14.txt';
 const marker='Mesh UI typed via relay '+requestId;
 const input=await service.call({deviceId,requestId,principal:'1'.repeat(64),tool:'ui.set_text',args:{expectedApp:'Notepad.exe',expectedWindow,
  expectedPid:22648,expectedWindowNumber:69010828,elementId:'42.61015500',name:'Text editor',text:marker}});
 const value=input.result??{};
 let readback=null;
 if(!input.error&&!value.error){
  const snapshot=await service.call({deviceId,requestId:randomUUID(),principal:'1'.repeat(64),tool:'ui.snapshot',args:{expectedApp:'Notepad.exe',expectedWindow,maxElements:100,includeValues:true}});
  readback=snapshot.result?.elements?.some(row=>typeof row.value==='string'&&row.value===marker)??false;
 }
 process.stdout.write(JSON.stringify({tool,requestId,inputOutcome:input.effectOutcome,inputError:input.error?.code??value.error?.code??null,
  written:value.written??false,valueVerified:value.verified??false,readbackMatches:readback})+'\n');
 process.exit(0);
}
if(tool==='owned-ui-save-close'){
 const expectedWindow='mesh-ui-owned-e9f28f39-6347-44c9-b12a-bbaf97957a14.txt';
 const path='C:\\Users\\Komlan\\AppData\\Local\\Temp\\komlan-agent-test-HHHmA3\\'+expectedWindow;
 const marker='Mesh UI typed via relay 7751c99d-6300-4b2b-b64b-814b536512d8';
 const target={expectedApp:'Notepad.exe',expectedWindow,expectedPid:22648,expectedWindowNumber:69010828};
 const save=await service.call({deviceId,requestId,principal:'1'.repeat(64),tool:'ui.key',args:{...target,key:'s',modifiers:['control']}});
 await new Promise(resolve=>setTimeout(resolve,400));
 const read=await service.call({deviceId,requestId:randomUUID(),principal:'1'.repeat(64),tool:'filesystem.read',args:{path,encoding:'utf8'}});
 const matches=read.result?.content===marker||read.result?.text===marker;
 let close=null,ownedTabStillOpen=null;
 if(matches){
  close=await service.call({deviceId,requestId:randomUUID(),principal:'1'.repeat(64),tool:'ui.key',args:{...target,key:'w',modifiers:['control']}});
  await new Promise(resolve=>setTimeout(resolve,400));
  const list=await service.call({deviceId,requestId:randomUUID(),principal:'1'.repeat(64),tool:'app.list',args:{}});
  ownedTabStillOpen=list.result?.apps?.some(row=>row.window?.includes(expectedWindow))??null;
 }
 process.stdout.write(JSON.stringify({tool,requestId,saveOutcome:save.effectOutcome,saveError:save.error?.code??save.result?.error?.code??null,
  savedReadbackMatches:matches,closeOutcome:close?.effectOutcome??null,closeError:close?.error?.code??close?.result?.error?.code??null,
  ownedTabStillOpen})+'\n');
 process.exit(0);
}
const args=tool==='screen.capture'?{path:process.env.PC_STAGING_CAPTURE_PATH??'C:\\Users\\Komlan\\AppData\\Local\\Temp\\komlan-agent-test-HHHmA3\\mesh-screen.png',returnBase64:true}:
 tool==='ui.snapshot'||tool==='ui.snapshot-elements'?{maxElements:100,includeValues:false,...(tool==='ui.snapshot-elements'?{expectedApp:'Notepad.exe',expectedWindow:'mesh-ui-owned-e9f28f39-6347-44c9-b12a-bbaf97957a14.txt'}:{})}:{};
const invokedTool=tool==='ui.snapshot-elements'?'ui.snapshot':tool;
const result=await service.call({deviceId,requestId,principal:'1'.repeat(64),tool:invokedTool,args});
if(tool==='screen.capture'){
 const blocks=content(result,'mesh.recovery.call'),value=result.result??{};
 process.stdout.write(JSON.stringify({tool,requestId,effectOutcome:result.effectOutcome,error:result.error?.code??null,verified:result.targetReplyVerified===true,
  bytes:value.bytes??null,sha256:value.sha256??null,mimeType:value.mimeType??null,inlineAvailable:value.inlineAvailable??null,
  imageDelivery:value.imageDelivery??null,visualObservationVerified:value.visualObservationVerified??null,
  imageBlock:blocks.some(block=>block.type==='image'),imageBase64Length:blocks.find(block=>block.type==='image')?.data?.length??0})+'\n');
}else if(tool==='ui.snapshot'){
 const value=result.result??{};
 process.stdout.write(JSON.stringify({tool,requestId,effectOutcome:result.effectOutcome,error:result.error?.code??value.error?.code??null,
  verified:result.targetReplyVerified===true,app:value.app??null,pid:value.pid??null,window:value.window??null,
  windowNumber:value.windowNumber??null,elementCount:value.elements?.length??null,providerIssues:value.providerIssues??null})+'\n');
}else if(tool==='ui.snapshot-elements'){
 const value=result.result??{};
 process.stdout.write(JSON.stringify({tool,requestId,error:result.error?.code??value.error?.code??null,app:value.app??null,pid:value.pid??null,
  window:value.window??null,windowNumber:value.windowNumber??null,elements:value.elements?.filter(e=>/edit|document|text/i.test(e.role??'')).map(e=>({elementId:e.elementId,role:e.role,name:e.name,secureInput:e.secureInput,enabled:e.enabled})).slice(0,30)??null})+'\n');
}else if(tool==='app.list'||tool==='ui.frontmost'){
 const value=result.result??{};
 process.stdout.write(JSON.stringify({tool,requestId,effectOutcome:result.effectOutcome,error:result.error?.code??value.error?.code??null,
  verified:result.targetReplyVerified===true,frontmost:tool==='ui.frontmost'?value:null,
  notepadRows:tool==='app.list'?JSON.parse(JSON.stringify(value)).apps?.filter(row=>/notepad/i.test(JSON.stringify(row)))??null:null,
  fields:Object.keys(value).sort()})+'\n');
}else{
 const value=result.result??{};
 process.stdout.write(JSON.stringify({tool,requestId,effectOutcome:result.effectOutcome,error:result.error?.code??null,verified:result.targetReplyVerified===true,
  hostname:value.hostname??value.computerName??value.computer??null,fields:Object.keys(value).sort()})+'\n');
}
