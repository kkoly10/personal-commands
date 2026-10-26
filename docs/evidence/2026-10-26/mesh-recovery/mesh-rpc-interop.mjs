import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {EventEmitter} from 'node:events';
import {deriveMeshRecoveryKey} from '/Users/komlankouhikocrecyolympe/Documents/PC-Mesh-AI-Recovery-20261026/cloud/connection/src/mesh-recovery-key.mjs';
import {MeshRpcTransport,createMeshRpcService} from '/Users/komlankouhikocrecyolympe/Documents/PC-Mesh-AI-Recovery-20261026/cloud/connection/src/mesh-recovery-rpc.mjs';
import {createMeshRecoveryLoopback} from '/Users/komlankouhikocrecyolympe/Documents/PC-Windows-Mesh-Loopback-20261026/agent/src/devices/mesh-recovery-loopback.mjs';
const deviceId='168acccf-016e-492c-8543-26b8b33c7049';
const requestId='3ac14188-e35e-44ef-8fa6-4f96bf1b4266';
const groupId='mesh//'+'B'.repeat(64),nodeId='node//'+'A'.repeat(64),master='a'.repeat(64);
const folder=await fs.mkdtemp(path.join(os.tmpdir(),'pc-mesh-interop-'));
let calls=0;const runtime={agent:{closed:false,registry:{get:tool=>({meta:{sideEffect:tool!=='system.health'},inputSchema:{properties:{operationId:{type:'string'}}}})}},async call(tool,args,{clientId}){calls++;assert.equal(clientId,'hub-'+'1'.repeat(64));return {tool,args,success:true};}};
const native=createMeshRecoveryLoopback({runtime,deviceId,credential:deriveMeshRecoveryKey(master,deviceId),stateDir:folder,port:0});
const address=await native.start();
const webSocketFactory=(url)=>{
 const ws=new EventEmitter();let tcp;
 ws.terminate=()=>tcp?.destroy();
 ws.send=(value,options,cb)=>{
  if(url.endsWith('/control.ashx')){const query=JSON.parse(value);cb?.();queueMicrotask(()=>ws.emit('message',Buffer.from(JSON.stringify({action:'nodes',responseid:query.responseid,nodes:{[groupId]:[{_id:nodeId,conn:1}]}})),false));}
  else{tcp.write(value,cb);}
 };
 if(url.endsWith('/control.ashx'))queueMicrotask(()=>ws.emit('open'));
 else{tcp=net.connect(address.port,'127.0.0.1');tcp.on('connect',()=>ws.emit('message',Buffer.from('c'),false));tcp.on('data',chunk=>ws.emit('message',chunk,true));tcp.on('error',error=>ws.emit('error',error));tcp.on('close',()=>ws.emit('close'));}
 return ws;
};
const config={origin:'https://remote.example',groupId,devices:{[deviceId]:{nodeId}}};
const transport=new MeshRpcTransport({origin:config.origin,username:'operator',password:'private',webSocketFactory,timeoutMs:5000,listTimeoutMs:5000});
const service=createMeshRpcService({config,transport,master});
const args={deviceId,requestId,principal:'1'.repeat(64),tool:'system.health',args:{refresh:true}};
try{
 const result=await service.call(args);
 assert.equal(result.targetReplyVerified,true);assert.equal(result.result.success,true);assert.equal(result.result.tool,'system.health');assert.equal(calls,1);
 const action={...args,tool:'filesystem.write',requestId:'0196d23a-5920-48b8-9826-cc8e9a4a7e96'};const firstAction=await service.call(action);assert.equal(firstAction.targetReplyVerified,true);assert.equal(calls,2);const replay=await service.call(action);assert.equal(replay.error.code,'MESH_RECOVERY_RESULT_ALREADY_RECORDED');assert.equal(calls,2);
 const wrong=createMeshRpcService({config,transport,master:'b'.repeat(64)});
 await assert.rejects(wrong.call({...args,requestId:'0196d23a-5920-48b8-9826-cc8e9a4a7e97'}),{code:'MESH_RPC_REPLY_UNVERIFIED',effectOutcome:'unknown'});assert.equal(calls,2);
 process.stdout.write(JSON.stringify({interop:'passed',nativeCalls:calls,verifiedResult:result.targetReplyVerified,replayCode:replay.error.code,wrongProofCode:'MESH_RPC_REPLY_UNVERIFIED'})+'\n');
}finally{await native.close();await fs.rm(folder,{recursive:true,force:true});}
