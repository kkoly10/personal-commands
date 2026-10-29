import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {createMeshKvmService} from '../../cloud/connection/src/mesh-kvm-mcp.mjs';
import {CONTROL_NOTICE_VERSION,controlFile} from '../src/authorization/local-consent.mjs';
import {createMeshKvmSidecar,meshKvmCredentialSeal} from '../src/devices/mesh-kvm-sidecar.mjs';
import {meshRecoveryProof} from '../src/devices/mesh-recovery-loopback.mjs';
import {windowsCloudRuntime} from '../src/devices/windows-cloud-runtime.mjs';
import {windowsProviders} from '../src/platform/windows.mjs';
import {tempConfig} from './helpers.mjs';

// Exercise the merged cloud Mesh KVM -> signed local listener -> authenticated
// Windows runtime -> native provider contract. No real credential or target is used.
const deviceId='168acccf-016e-492c-8543-26b8b33c7049';
const target={expectedApp:'fixture.exe',expectedWindow:'Owned password fixture',expectedPid:43210,expectedWindowNumber:654321};
const field={name:'[password control]',role:'Edit',elementId:'42.100.3'};
const digest=value=>createHash('sha256').update(value).digest('hex');

function exchange(port,request){
 return new Promise((resolve,reject)=>{
  let output='';const socket=net.connect(port,'127.0.0.1');
  socket.on('connect',()=>socket.write(JSON.stringify(request)+'\n'));
  socket.on('data',chunk=>output+=chunk.toString());socket.on('error',reject);
  socket.on('end',()=>{try{resolve(JSON.parse(output.trim()));}catch(error){reject(error);}});
 });
}

async function fixture(t){
 const config=await tempConfig({platform:'win32',mode:'developer',enableUiAutomation:true,enableScreenCapture:true,
  policyProfile:'personal_trusted_owner',authorizationPolicyEnforced:true,controlBasis:'local_user_consent'});
 config.meshKvmCaptureDir=path.join(config.__root,'mesh-kvm-captures');
 const ownerToken='owned-mesh-password-test-'+randomUUID(),principal=digest(ownerToken);
 const credential=randomBytes(32).toString('base64url'),png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(48,42)]);
 const nativeRequests=[],nativeEffects=[];let cloud,sidecar;
 const select=mode=>fs.writeFile(controlFile(config.stateDir),JSON.stringify({version:1,mode,noticeVersion:CONTROL_NOTICE_VERSION,
  confirmedOnDevice:true,updatedAt:new Date().toISOString()}),{mode:0o600});
 t.after(async()=>{try{await sidecar?.close();await cloud?.close();}finally{await fs.rm(config.__root,{recursive:true,force:true});}});
 await select('full');await fs.writeFile(path.join(config.__root,'mesh-recovery.dpapi'),'owned sealed credential',{mode:0o600});
 const desktop=async request=>{
  if(request.action==='snapshot')return {app:'fixture.exe',pid:target.expectedPid,window:'Owned password fixture',
   windowNumber:target.expectedWindowNumber,elements:[{...field,password:true}]};
  nativeRequests.push(request);
  if(request.expectedApp!==target.expectedApp||request.expectedPid!==target.expectedPid||
   request.expectedWindowNumber!==target.expectedWindowNumber)throw Object.assign(Error('Exact target changed'),{code:'TARGET_PROCESS_MISMATCH'});
  if(request.allowPasswordInput!==true)throw Object.assign(Error('Full required'),{code:'PASSWORD_INPUT_REQUIRES_FULL_CONTROL'});
  nativeEffects.push({action:request.action,sha256:digest(request.text)});
  return {target:{app:'fixture.exe',pid:target.expectedPid,windowNumber:target.expectedWindowNumber},
   ...(request.action==='set_text'?{written:true,verified:false}:{typed:true,executionVerified:false}),
   secureInput:true,secretReturned:false,submissionRequested:false};
 };
 const providers=windowsProviders(config,{platform:'win32',desktop}).filter(row=>['ui.snapshot','ui.set_text','ui.type'].includes(row.tool));
 providers.push({tool:'screen.capture',platform:'win32',execute:async args=>{
  await fs.writeFile(args.path,png);
  return {path:args.path,mimeType:'image/png',bytes:png.length,sha256:digest(png),inlineAvailable:false};
 }});
 cloud=windowsCloudRuntime(config,{deviceToken:'synthetic-mesh-kvm-password-token',capabilityProviders:providers});
 await cloud.agent.init();
 const seal=await meshKvmCredentialSeal(config.__root);
 sidecar=createMeshKvmSidecar({runtime:cloud,config,connectionDir:config.__root,deviceId,port:0,
  readCredential:async()=>({credential,seal}),retryMs:60000});
 await sidecar.start();assert.equal(sidecar.status().code,'LISTENING');
 const signed=(tool,args,requestId=randomUUID())=>{
  const body={version:1,requestId,deviceId,principal,tool,args};
  return {...body,proof:meshRecoveryProof(credential,body)};
 };
 const invoke=async({deviceId:requestedDeviceId=deviceId,requestId,principal:requestedPrincipal=principal,tool,args})=>{
  const body={version:1,requestId,deviceId:requestedDeviceId,principal:requestedPrincipal,tool,args};
  const response=await exchange(sidecar.status().port,{...body,proof:meshRecoveryProof(credential,body)});
  return {...response,tool,targetReplyVerified:true};
 };
 return {config,cloud,sidecar,select,ownerToken,principal,nativeRequests,nativeEffects,png,signed,invoke};
}

test('Mesh KVM password writes require Full, keep exact targets, and redact receipts and audit',async t=>{
 const f=await fixture(t),service=createMeshKvmService({kvmCall:f.invoke},{ownerToken:f.ownerToken});
 const secret='synthetic café 🧪 '+randomUUID();
 const requests=[['ui.set_text',{...target,...field,text:secret}],['ui.type',{...target,text:secret}]];
 for(const [tool,args]of requests){
  const result=await service.act({deviceId,requestId:randomUUID(),tool,args});
  assert.equal(result.effectOutcome,'completed');assert.equal(result.verificationScope,'NATIVE_TOOL_RESULT_ONLY');
  assert.equal(result.result.secureInput,true);assert.equal(result.result.secretReturned,false);
  assert.equal(result.result.submissionRequested,false);assert.equal(JSON.stringify(result).includes(secret),false);
 }
 assert.deepEqual(f.nativeEffects.map(row=>row.action),['set_text','type']);
 assert.equal(f.nativeRequests.length,2);
 for(const request of f.nativeRequests){
  assert.equal(request.allowPasswordInput,true);assert.equal(request.text,secret);
  for(const [key,value]of Object.entries(target))assert.equal(request[key],value);
 }
 const before=f.nativeEffects.length;
 for(const [tool,args]of requests){
  await assert.rejects(service.act({deviceId,requestId:randomUUID(),tool,args:{...args,expectedPid:undefined}}),
   {code:'MESH_KVM_EXACT_TARGET_REQUIRED'});
  const changed=await service.act({deviceId,requestId:randomUUID(),tool,args:{...args,expectedPid:target.expectedPid+1}});
  assert.equal(changed.error.code,'TARGET_PROCESS_MISMATCH');assert.equal(changed.effectOutcome,'unknown');
  const forged=await service.act({deviceId,requestId:randomUUID(),tool,args:{...args,allowPasswordInput:true}});
  assert.equal(forged.error.code,'INVALID_ARGUMENT');assert.equal(forged.effectOutcome,'unknown');
  assert.equal(f.nativeEffects.length,before);
 }
 const audit=await fs.readFile(f.config.auditLogFile,'utf8');
 const journal=await Promise.all((await fs.readdir(path.join(f.config.__root,'mesh-recovery-requests')))
  .map(file=>fs.readFile(path.join(f.config.__root,'mesh-recovery-requests',file),'utf8')));
 assert.equal(audit.includes(secret),false);assert.equal(journal.join('').includes(secret),false);
 const rows=audit.trim().split(/\r?\n/).map(line=>JSON.parse(line));
 const successes=rows.filter(row=>row.ok&&['ui.set_text','ui.type'].includes(row.tool));
 assert.deepEqual(successes.map(row=>row.tool),['ui.set_text','ui.type']);
 assert(successes.every(row=>row.args.text.redacted===true&&row.args.text.sha256===digest(secret)));
});

test('Mesh KVM password input and captures stop before native dispatch after Restricted or Stop',async t=>{
 const f=await fixture(t),service=createMeshKvmService({kvmCall:f.invoke},{ownerToken:f.ownerToken});
 const secret='synthetic denied '+randomUUID();
 const requests=[['ui.set_text',{...target,...field,text:secret}],['ui.type',{...target,text:secret}]];
 const request=(tool,args)=>service.act({deviceId,requestId:randomUUID(),tool,args});
 await f.select('restricted');
 for(const [tool,args]of requests){
  const denied=await request(tool,args);
  assert.equal(denied.error.code,'MESH_FULL_CONTROL_REQUIRED');assert.equal(denied.effectOutcome,'unknown');
  assert.equal(JSON.stringify(denied).includes(secret),false);
 }
 assert.equal(f.nativeRequests.length,0);assert.equal(f.nativeEffects.length,0);
 await f.select('full');await fs.writeFile(f.config.killSwitchFile,'stop');
 for(const [tool,args]of requests){
  const denied=await request(tool,args);
  assert.equal(denied.error.code,'KILL_SWITCH_ACTIVE');assert.equal(denied.effectOutcome,'unknown');
  assert.equal(JSON.stringify(denied).includes(secret),false);
 }
 assert.equal(f.nativeRequests.length,0);assert.equal(f.nativeEffects.length,0);
 await fs.rm(f.config.killSwitchFile);
 const observation=await f.invoke({requestId:randomUUID(),tool:'ui.snapshot',args:{includeValues:true,maxElements:50}});
 assert.equal(observation.effectOutcome,'completed');assert.equal(JSON.stringify(observation).includes(secret),false);
 assert.equal(observation.result.elements[0].secureInput,true);assert.equal(observation.result.elements[0].value,undefined);
 const capture=await f.invoke({requestId:randomUUID(),tool:'screen.capture',args:{returnBase64:false}});
 assert.equal(capture.effectOutcome,'completed');assert.equal(JSON.stringify(capture).includes(secret),false);
 const page=await f.invoke({requestId:randomUUID(),tool:'filesystem.read',args:{path:capture.result.path,
  encoding:'base64',byteOffset:0,byteLength:65536,expectedSha256:capture.result.sha256}});
 assert.equal(page.effectOutcome,'completed');assert.equal(page.result.data, f.png.toString('base64'));
 assert.equal(Buffer.from(page.result.data,'base64').includes(Buffer.from(secret)),false);
});
