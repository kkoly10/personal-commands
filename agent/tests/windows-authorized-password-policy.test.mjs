import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {windowsCloudRuntime} from '../src/devices/windows-cloud-runtime.mjs';
import {windowsProviders} from '../src/platform/windows.mjs';
import {CONTROL_NOTICE_VERSION,controlFile} from '../src/authorization/local-consent.mjs';
import {tempConfig} from './helpers.mjs';

// These portable tests cover authenticated policy dispatch and output/audit
// boundaries. Providers are mocked; actual Windows password entry is verified
// separately against a disposable native fixture.
const clientId='hub-'+'c'.repeat(64);
const target={expectedApp:'powershell.exe',expectedWindow:'Personal Commands Acceptance Fixture',expectedPid:43210,expectedWindowNumber:654321};
function requests(text){return [
 ['ui.set_text',{...target,name:'[password control]',role:'Edit',elementId:'42.100.3',text}],
 ['ui.type',{...target,text}]
];}
async function select(config,mode){
 await fs.writeFile(controlFile(config.stateDir),JSON.stringify({version:1,mode,noticeVersion:CONTROL_NOTICE_VERSION,confirmedOnDevice:true,updatedAt:new Date().toISOString()}),{mode:0o600});
}
async function fixture(t,{overrides={},providerResult}={}){
 const config=await tempConfig({platform:'win32',mode:'developer',enableUiAutomation:true,policyProfile:'personal_trusted_owner',authorizationPolicyEnforced:true,controlBasis:'local_user_consent',...overrides});
 let cloud;
 t.after(async()=>{try{await cloud?.close();}finally{await fs.rm(config.__root,{recursive:true,force:true});}});
 await select(config,'full');
 const calls=[],nativeRequests=[];
 const providers=windowsProviders(config,{platform:'win32',desktop:async request=>{
  nativeRequests.push({...request});
  const tool=request.action==='set_text'?'ui.set_text':'ui.type';
  return providerResult?providerResult(tool,request):{[tool==='ui.set_text'?'written':'typed']:true,verified:false,secretReturned:false,submissionRequested:false,provider:'mock-windows-uia'};
 }}).filter(provider=>['ui.set_text','ui.type'].includes(provider.tool));
 cloud=windowsCloudRuntime(config,{deviceToken:'synthetic-password-policy-device-token',capabilityProviders:providers.map(provider=>({...provider,
  execute:async(args,context)=>{
   calls.push({tool:provider.tool,args:{...args},actorKind:context.actorKind,mode:context.effectiveConfig.mode});
   return provider.execute(args,context);
  }
 }))});
 await cloud.agent.init();
 return {config,cloud,calls,nativeRequests,call:(tool,args)=>cloud.call(tool,args,{clientId})};
}
function syntheticPassword(){return 'synthetic caf\u00e9 \ud83e\uddea '+randomUUID();}
async function deniedWrites(f,code,label){
 for(const [tool,args]of requests(syntheticPassword())){
  await assert.rejects(f.call(tool,{...args,operationId:'password-policy-'+label+'-'+tool.replaceAll('.','-')}),error=>{
   assert.equal(error.code,code);
   return true;
  });
 }
}

test('authenticated Windows password writes use existing local Full selection and redact actual runtime audits',async t=>{
 const f=await fixture(t),text=syntheticPassword(),results=[];
 for(const [tool,args]of requests(text))results.push(await f.call(tool,{...args,operationId:'password-full-'+tool.replaceAll('.','-')}));
 assert.equal(f.config.mode,'developer');
 assert.deepEqual(f.calls.map(c=>[c.tool,c.mode,c.actorKind]),[['ui.set_text','full','ai'],['ui.type','full','ai']]);
 for(const call of f.calls){
  assert.equal(call.args.text,text);
  for(const [key,value]of Object.entries(target))assert.equal(call.args[key],value);
 }
 assert.equal(f.calls[0].args.name,'[password control]');
 assert.equal(f.calls[0].args.elementId,'42.100.3');
 assert.equal(f.nativeRequests.length,2);
 assert(f.nativeRequests.every(request=>request.allowPasswordInput===true));
 assert.equal(results[0].written,true);assert.equal(results[1].typed,true);
 for(const result of results){assert.equal(result.verified,false);assert.equal(result.secretReturned,false);assert.equal(result.submissionRequested,false);}
 assert.equal(JSON.stringify(results).includes(text),false);
 const audit=await fs.readFile(f.config.auditLogFile,'utf8');
 assert.equal(audit.includes(text),false);
 const rows=audit.trim().split(/\r?\n/).map(line=>JSON.parse(line));
 assert.deepEqual(rows.map(row=>row.tool),['ui.set_text','ui.type']);
 for(const row of rows){
  assert.equal(row.ok,true);assert.equal(row.clientId,clientId);assert.equal(row.actorKind,'ai');
  assert.deepEqual(row.args.text,{redacted:true,chars:text.length,sha256:createHash('sha256').update(text).digest('hex')});
 }
});

test('Windows providers derive private password permission only from effective Full context',async()=>{
 const observed=[];
 const providers=windowsProviders({platform:'win32',mode:'full'},{platform:'win32',desktop:async request=>{observed.push(request);return {fixtureOnly:true};}});
 for(const [tool,args]of requests(syntheticPassword())){
  const provider=providers.find(p=>p.tool===tool);assert(provider);
  assert.equal(Object.hasOwn(provider.inputProperties,'allowPasswordInput'),false);
  for(const [context,claimed,expected]of [
   [undefined,true,false],
   [{mode:'full',allowPasswordInput:true},true,false],
   [{effectiveConfig:{mode:'developer'}},true,false],
   [{effectiveConfig:{mode:'observe'}},true,false],
   [{effectiveConfig:{mode:'FULL'}},true,false],
   [{effectiveConfig:{mode:'full'}},false,true],
   [{effectiveConfig:{mode:'full'}},'false',true]
  ]){
   const callerArgs={...args,allowPasswordInput:claimed};
   await provider.execute(callerArgs,context);
   const request=observed.at(-1);
   assert.equal(request.allowPasswordInput,expected);
   assert.equal(request.action,tool==='ui.set_text'?'set_text':'type');
   assert.equal(request.text,args.text);
   assert.equal(callerArgs.allowPasswordInput,claimed);
  }
 }
 assert.equal(observed.length,14);
});

test('the authenticated Windows tool schemas reject caller-supplied password permission flags',async t=>{
 const f=await fixture(t);
 for(const [tool,args]of requests(syntheticPassword())){
  const descriptor=f.cloud.agent.listTools().find(p=>p.name===tool);assert(descriptor);
  assert.equal(Object.hasOwn(descriptor.inputSchema.properties,'allowPasswordInput'),false);
  await assert.rejects(f.call(tool,{...args,allowPasswordInput:true}),{code:'INVALID_ARGUMENT'});
 }
 assert.equal(f.calls.length,0);assert.equal(f.nativeRequests.length,0);
});

test('Windows password dispatch still redacts a structured secret mistakenly returned by a provider',async t=>{
 const f=await fixture(t,{providerResult:(_tool,args)=>({password:args.text,fixtureOnly:true})}),text=syntheticPassword();
 for(const [tool,args]of requests(text)){
  const result=await f.call(tool,{...args,operationId:'password-output-'+tool.replaceAll('.','-')});
  assert.equal(result.password,'[REDACTED]');
  assert.equal(JSON.stringify(result).includes(text),false);
 }
 assert.equal(f.calls.length,2);
});

test('switching local Full to Restricted blocks the next password write before provider dispatch',async t=>{
 const f=await fixture(t);
 const [tool,args]=requests(syntheticPassword())[0];
 await f.call(tool,{...args,operationId:'password-before-restricted'});
 assert.equal(f.calls.length,1);
 await select(f.config,'restricted');
 for(const [nextTool,nextArgs]of requests(syntheticPassword()))await assert.rejects(f.call(nextTool,{...nextArgs,operationId:'password-restricted-'+nextTool.replaceAll('.','-')}),error=>{
  assert.equal(error.code,'AUTHORIZATION_REQUIRED');
  assert.equal(error.details.reasonCode,'OWNER_AUTHENTICATION_REQUIRED');
  return true;
 });
 assert.equal(f.calls.length,1);
});

for(const [label,overrides,marker,code]of [
 ['observe',{mode:'observe'},null,'MODE_READ_ONLY'],
 ['disabled-ui',{enableUiAutomation:false},null,'CAPABILITY_DISABLED'],
 ['stop',{},'KILL_SWITCH','KILL_SWITCH_ACTIVE'],
 ['private',{},'PRIVATE_HUMAN','PRIVATE_HUMAN_ACTIVE']
])test('Windows password writes respect '+label+' before provider dispatch',async t=>{
 const f=await fixture(t,{overrides});
 if(marker)await fs.writeFile(marker==='KILL_SWITCH'?f.config.killSwitchFile:path.join(f.config.stateDir,marker),'owned synthetic policy fixture');
 await deniedWrites(f,code,label);
 assert.equal(f.calls.length,0);
});

test('revoked authenticated Windows clients cannot dispatch either password write',async t=>{
 const f=await fixture(t),[tool,args]=requests(syntheticPassword())[0];
 await f.call(tool,{...args,operationId:'password-before-client-revoke'});
 f.cloud.registry.revoke(clientId);
 await deniedWrites(f,'CLIENT_REVOKED','revoked');
 assert.equal(f.calls.length,1);
});
