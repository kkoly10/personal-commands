import {AgentError} from '../errors.mjs';

const fail=()=>{throw new AgentError('Expected one exact typed administrative operation; arbitrary commands and overrides are not accepted.','MAINTENANCE_ADMIN_ARGUMENTS_INVALID');};
const string=(v,max=256)=>typeof v==='string'&&v.length>0&&v.length<=max&&v===v.trim()&&!/[\x00-\x1f\x7f]/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const exact=(o,fields)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===fields.length&&Object.keys(o).every(k=>fields.includes(k));
export const adminOperationKinds=Object.freeze(['network_adapter','service_control','driver_package_remove']);

// Stable explicit field order is also the privileged request fingerprint input.
// The native broker validates the same fields again before accepting a queue item.
export function normalizeAdminOperation(o){
 if(!o||typeof o!=='object'||Array.isArray(o))return fail();
 if(o.kind==='network_adapter'){
  if(!exact(o,['kind','action','instanceId','expectedName','expectedDriverVersion'])||!['enable','disable'].includes(o.action)||
   !string(o.instanceId,512)||!/^[A-Za-z0-9_&{}#.()+\\-]+$/.test(o.instanceId)||!o.instanceId.includes('\\')||
   !string(o.expectedName)||!string(o.expectedDriverVersion,64)||!/^\d+(?:\.\d+){1,7}$/.test(o.expectedDriverVersion))return fail();
  return {kind:o.kind,action:o.action,instanceId:o.instanceId,expectedName:o.expectedName,expectedDriverVersion:o.expectedDriverVersion};
 }
 if(o.kind==='service_control'){
  if(!exact(o,['kind','action','serviceName','expectedName','expectedBinarySha256'])||!['start','stop','automatic','manual','disabled'].includes(o.action)||
   !string(o.serviceName,128)||!/^[A-Za-z0-9_. -]+$/.test(o.serviceName)||!string(o.expectedName)||!hash(o.expectedBinarySha256))return fail();
  return {kind:o.kind,action:o.action,serviceName:o.serviceName,expectedName:o.expectedName,expectedBinarySha256:o.expectedBinarySha256};
 }
 if(o.kind==='driver_package_remove'){
  if(!exact(o,['kind','publishedName','expectedInfSha256'])||typeof o.publishedName!=='string'||!/^oem\d{1,5}\.inf$/.test(o.publishedName)||!hash(o.expectedInfSha256))return fail();
  return {kind:o.kind,publishedName:o.publishedName,expectedInfSha256:o.expectedInfSha256};
 }
 return fail();
}
const text=(max=256)=>({type:'string',minLength:1,maxLength:max});
const digest={type:'string',pattern:'^[a-f0-9]{64}$'};
const schema=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
export const adminOperationSchema={oneOf:[
 schema({kind:{const:'network_adapter'},action:{enum:['enable','disable']},instanceId:text(512),expectedName:text(),expectedDriverVersion:text(64)}),
 schema({kind:{const:'service_control'},action:{enum:['start','stop','automatic','manual','disabled']},serviceName:text(128),expectedName:text(),expectedBinarySha256:digest}),
 schema({kind:{const:'driver_package_remove'},publishedName:{type:'string',pattern:'^oem[0-9]{1,5}\\.inf$'},expectedInfSha256:digest})
]};

export function verifiedAdminResult(request,result){
 if(result?.state!=='completed'||result?.elevatedObserved!==true||!Array.isArray(result.steps)||result.steps.length!==1)return false;
 const s=result.steps[0];let operation;try{operation=normalizeAdminOperation(JSON.parse(request.adminOperationJson));}catch{return false;}
 if(s.command!=='windows.admin_operation'||s.operationKind!==operation.kind||s.operationJson!==request.adminOperationJson||s.exitCode!==0||
  s.readbackState!=='verified'||s.scopeVerified!==true||s.connectivityPreserved!==true||s.restartRequired!==false)return false;
 if(operation.kind==='network_adapter')return s.after?.instanceId===operation.instanceId&&s.after?.name===operation.expectedName&&
  s.after?.driverVersion===operation.expectedDriverVersion&&s.after?.problemCode===(operation.action==='enable'?0:22);
 if(operation.kind==='service_control')return s.after?.name===operation.serviceName&&s.after?.displayName===operation.expectedName&&
  s.after?.binarySha256===operation.expectedBinarySha256&&(operation.action==='start'?s.after?.state==='Running':
   operation.action==='stop'?s.after?.state==='Stopped':s.after?.startMode===({automatic:'Auto',manual:'Manual',disabled:'Disabled'})[operation.action]);
 return s.after?.publishedName===operation.publishedName&&s.after?.present===false&&s.backupVerified===true&&typeof s.backupSha256==='string'&&hash(s.backupSha256);
}
