import {WindowsAdmin} from './windows-admin.mjs';

export function registerWindowsAdminTools(registry,config,refine=descriptor=>descriptor){
 if((config.platform??process.platform)!=='win32')return null;
 const admin=new WindowsAdmin(config);
 const identity={operationId:{type:'string',minLength:8,maxLength:128,pattern:'^[a-zA-Z0-9][a-zA-Z0-9:_.-]*$'}};
 const schema=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
 const read={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false};
 const tools=[
  {name:'system.admin.exec',description:'Run an exact signed administrator command on this Windows computer through an already enrolled protected broker. Full Control permits general administrative commands without a command-category allowlist. Requires an authenticated exact-job ticket and the enrolled Windows authority. Bind scripts/installers with inputFiles hashes; full admin commands are not a sandbox. No per-command UAC prompt. A process exit does not prove the requested repair succeeded; use system.admin.status and independent readback.',
   meta:{sideEffect:true,maintenanceReceipt:true,capability:'shell',risk:'full',annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:true,openWorldHint:true}},
   inputSchema:schema({...identity,executable:{type:'string',minLength:4,maxLength:1024},expectedExecutableSha256:{type:'string',pattern:'^[a-f0-9]{64}$'},inputFiles:{type:'array',maxItems:32,items:schema({path:{type:'string',minLength:4,maxLength:1024},sha256:{type:'string',pattern:'^[a-f0-9]{64}$'}},['path','sha256'])},arguments:{type:'array',maxItems:128,items:{type:'string',maxLength:8192}},cwd:{type:'string',maxLength:1024},timeoutMs:{type:'integer',minimum:1000,maximum:1800000}},['operationId','executable','expectedExecutableSha256','arguments']),
   handler:(a,c)=>admin.run(a,c)},
  {name:'system.admin.status',description:'Read a protected receipt for one signed administrator job. Does not run or retry an effect.',meta:{sideEffect:false,capability:'system',annotations:read},inputSchema:schema(identity,['operationId']),handler:(a,c)=>admin.status(a,c)},
  {name:'system.admin.cancel',description:'Request cancellation of one signed administrator job. Committed effects are not rolled back.',meta:{sideEffect:true,maintenanceReceipt:true,emergencyControl:true,capability:'process',annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:true,openWorldHint:false}},inputSchema:schema(identity,['operationId']),handler:(a,c)=>admin.cancel(a,c)}
 ];
 for(const tool of tools){if(registry.has(tool.name))throw Error('Duplicate administrator tool');registry.set(tool.name,refine(tool,config));}
 registry.admin=admin;return admin;
}
