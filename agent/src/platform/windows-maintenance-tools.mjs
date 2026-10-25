import {WindowsMaintenance,maintenancePlans} from './windows-maintenance.mjs';

export function registerWindowsMaintenanceTools(registry,config,refine=descriptor=>descriptor){
 const maintenance=new WindowsMaintenance(config);
 const identity={operationId:{type:'string',minLength:8,maxLength:128,pattern:'^[a-zA-Z0-9][a-zA-Z0-9:_.-]*$'}};
 const schema=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
 const annotation=(readOnly,destructive=false)=>({readOnlyHint:readOnly,destructiveHint:destructive,idempotentHint:true,openWorldHint:false});
 const tools=[
  {name:'system.privileges',description:'Inspect the actual Windows execution token and fixed maintenance executor. Connection login and Full mode do not imply administrator elevation. Read-only; does not restart or enroll a worker.',meta:{sideEffect:false,capability:'system',annotations:annotation(true)},inputSchema:schema({}),handler:()=>maintenance.privileges()},
  {name:'system.maintenance.run',description:'Run one fixed Windows DISM/SFC diagnostic batch or exact PortableOperatingSystem repair under a real administrator token. Reuse the original task instruction. Repair plans require a separately owner-enrolled, OS-verified fixed executor and administrator-owned receipts. The read-only probe may use an existing elevated token. Never requests a per-task login, UAC prompt or desktop approval. Missing administrator capability is reported without dispatch. No arbitrary elevated commands. The fixed executor is provisioned once by an OS-authorized setup process, not by a task. Stable operationId; inspect status after uncertain replies. Completion proves OS command exits, not the entire user goal.',meta:{sideEffect:true,maintenanceReceipt:true,capability:'shell',risk:'full',annotations:{...annotation(false,true),openWorldHint:true}},inputSchema:schema({...identity,plan:{type:'string',enum:[...maintenancePlans]},expectedHostname:{type:'string',minLength:1,maxLength:128}},['operationId','plan']),handler:(a,c)=>maintenance.run(a,c)},
  {name:'system.maintenance.status',description:'Read this authenticated client-owned Windows maintenance receipt without repeating the repair or elevation prompt. A completed OS command is not proof the original problem is fixed.',meta:{sideEffect:false,capability:'system',annotations:annotation(true)},inputSchema:schema(identity,['operationId']),handler:(a,c)=>maintenance.status(a,c)},
  {name:'system.maintenance.cancel',description:'Request cancellation of this client-owned Windows maintenance batch. The elevated helper stops its owned process job and checks Stop and Private Human. Inspect status for actual cancellation; committed effects are not rolled back.',meta:{sideEffect:true,maintenanceReceipt:true,emergencyControl:true,capability:'process',annotations:annotation(false)},inputSchema:schema(identity,['operationId']),handler:(a,c)=>maintenance.cancel(a,c)}
 ];
 for(const tool of tools){if(registry.has(tool.name))throw Error('Duplicate maintenance tool');registry.set(tool.name,refine(tool,config));}
 registry.maintenance=maintenance;return maintenance;
}
