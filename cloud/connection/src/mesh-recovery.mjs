import {randomUUID} from 'node:crypto';
import WebSocket from 'ws';

const fail=(code,extra={})=>Object.assign(Error(code),{code,...extra});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const node=/^node\/\/[A-Za-z0-9@$]{64}$/;
const group=/^mesh\/\/[A-Za-z0-9@$]{64}$/;
const hexNode=/^[a-f0-9]{96}$/i;
const winState=/^[A-Za-z]:\\Users\\[^\\/:*?"<>|]+\\\.personal-commands-device\\runtime$/i;
const winUser=/^[^\\/:*?"<>|]{1,100}\\[^\\/:*?"<>|]{1,100}$/;
const diagnostics=new Set(['identity','windows_version','agent_task','update_service']);

function nodeBytes(value){
 if(hexNode.test(value))return Buffer.from(value,'hex');
 if(!node.test(value))return null;
 const encoded=value.slice(6),bytes=Buffer.from(encoded.replaceAll('@','+').replaceAll('$','/'),'base64');
 return bytes.length===48&&bytes.toString('base64').replaceAll('+','@').replaceAll('/','$')===encoded?bytes:null;
}
function field(value){return typeof value==='string'?value.replaceAll("'","''"):'';}

// This is independent recovery enrollment, not a view of Supabase presence.
// Removing a mapping revokes this path even when the normal hub is unavailable.
export function parseMeshRecoveryConfig(raw){
 if(!raw)return null;
 let value;try{value=JSON.parse(raw);}catch{throw fail('MESH_CONFIG_INVALID');}
 if(!value||Array.isArray(value)||typeof value!=='object'||value.provider!=='meshcentral'||
   Object.keys(value).some(k=>!['provider','origin','groupId','devices','disabledDevices'].includes(k))||
   !group.test(value.groupId??'')||!value.devices||Array.isArray(value.devices)||typeof value.devices!=='object')throw fail('MESH_CONFIG_INVALID');
 if(value.disabledDevices!==undefined&&(!Array.isArray(value.disabledDevices)||value.disabledDevices.length>256||
  value.disabledDevices.some(id=>typeof id!=='string'||!uuid.test(id))||
  new Set(value.disabledDevices.map(id=>id.toLowerCase())).size!==value.disabledDevices.length))throw fail('MESH_CONFIG_INVALID');
 let url;try{url=new URL(value.origin);}catch{throw fail('MESH_CONFIG_INVALID');}
 if(url.protocol!=='https:'||url.origin!==value.origin||url.pathname!=='/'||url.search||url.hash||url.username||url.password)throw fail('MESH_CONFIG_INVALID');
 const devices={},seen=new Set();
 for(const [id,entry] of Object.entries(value.devices)){
  const bytes=nodeBytes(entry?.nodeId??''),canonical=bytes?.toString('hex');
  if(!uuid.test(id)||!entry||Array.isArray(entry)||typeof entry!=='object'||
    Object.keys(entry).some(k=>!['nodeId','stateDir','expectedUser'].includes(k))||
    !canonical||((entry.stateDir===undefined&&entry.expectedUser!==undefined)||(entry.stateDir!==undefined&&entry.expectedUser===undefined))||
    (entry.stateDir!==undefined&&(!winState.test(entry.stateDir)||!winUser.test(entry.expectedUser)))||
    Object.hasOwn(devices,id.toLowerCase())||seen.has(canonical))throw fail('MESH_CONFIG_INVALID');
  seen.add(canonical);
  // MeshCentral accepts the canonical base64 node identity, not a partial ID.
  devices[id.toLowerCase()]={nodeId:'node//'+bytes.toString('base64').replaceAll('+','@').replaceAll('/','$'),
   ...(entry.stateDir===undefined?{}:{stateDir:entry.stateDir,expectedUser:entry.expectedUser})};
 }
 return Object.freeze({origin:url.origin,groupId:value.groupId,devices:Object.freeze(devices),disabledDevices:Object.freeze((value.disabledDevices??[]).map(id=>id.toLowerCase()))});
}

// Controlled migration of ONE previously pinned owner device when MeshCentral
// has re-enrolled its agent. Kept separate from the sensitive original config:
// all other node pins, disabled UUIDs, owner state and group are preserved.
// A bad override is never silently ignored.
export function overrideMeshRecoveryNode(config,raw){
 if(!raw)return config;
 if(!config||typeof raw!=='string'||raw.length>2048)throw fail('MESH_CONFIG_INVALID');
 let change;try{change=JSON.parse(raw);}catch{throw fail('MESH_CONFIG_INVALID');}
 const fields=['deviceId','groupId','nodeId','version'];
 if(!change||Array.isArray(change)||typeof change!=='object'||
  Object.keys(change).sort().join(',')!==fields.join(',')||change.version!==1||
  change.groupId!==config.groupId||typeof change.deviceId!=='string'||
  !uuid.test(change.deviceId)||change.deviceId!==change.deviceId.toLowerCase()||
  !Object.hasOwn(config.devices,change.deviceId)||config.disabledDevices.includes(change.deviceId)||
  !nodeBytes(change.nodeId))throw fail('MESH_CONFIG_INVALID');
 const devices={...config.devices,[change.deviceId]:{...config.devices[change.deviceId],nodeId:change.nodeId}};
 // Revalidate all canonical node identities and cross-device uniqueness.
 return parseMeshRecoveryConfig(JSON.stringify({provider:'meshcentral',origin:config.origin,groupId:config.groupId,
  devices,disabledDevices:config.disabledDevices}));
}

// The target script has no model-supplied PowerShell. A fresh owner-control
// read is made on the target for every probe; missing/unreadable state denies.
export function meshDiagnosticScript({deviceId,requestId,entry,diagnostic}){
 if(!uuid.test(deviceId)||!uuid.test(requestId)||!entry||!winState.test(entry.stateDir??'')||!winUser.test(entry.expectedUser??'')||!diagnostics.has(diagnostic))throw fail('MESH_INPUT_INVALID');
 const task=diagnostic==='identity'?"$data = @{ computer = $env:COMPUTERNAME; user = $identity }":
  diagnostic==='windows_version'?"$os=Get-CimInstance Win32_OperatingSystem; $data=@{ caption=$os.Caption; version=$os.Version; build=$os.BuildNumber; architecture=$os.OSArchitecture }":
  diagnostic==='agent_task'?"$task=Get-ScheduledTask -TaskName 'Personal Commands Device' -ErrorAction Stop; $info=Get-ScheduledTaskInfo -TaskName 'Personal Commands Device' -ErrorAction Stop; $data=@{ state=[string]$task.State; lastRunTime=$info.LastRunTime.ToUniversalTime().ToString('o'); lastTaskResult=$info.LastTaskResult }":
  "$service=Get-Service -Name wuauserv -ErrorAction Stop; $data=@{ name=$service.Name; status=[string]$service.Status; startType=[string]$service.StartType }";
 return `$ErrorActionPreference='Stop'\n$pcResult=@{version=1;deviceId='${field(deviceId)}';requestId='${field(requestId)}';diagnostic='${diagnostic}';verified=$false;reasonCode='MESH_TARGET_STATE_UNAVAILABLE'}\ntry {\n $state='${field(entry.stateDir)}'\n $expected='${field(entry.expectedUser)}'\n $identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name\n if($identity -ine $expected){throw 'MESH_TARGET_USER_CHANGED'}\n $dir=Get-Item -LiteralPath $state -Force -ErrorAction Stop\n if(-not $dir.PSIsContainer -or ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'MESH_TARGET_STATE_UNTRUSTED'}\n if(Test-Path -LiteralPath (Join-Path $state 'KILL_SWITCH') -ErrorAction Stop){throw 'KILL_SWITCH_ACTIVE'}\n if(Test-Path -LiteralPath (Join-Path $state 'PRIVATE_HUMAN') -ErrorAction Stop){throw 'PRIVATE_HUMAN_ACTIVE'}\n $control=Get-Item -LiteralPath (Join-Path $state 'full-control.json') -Force -ErrorAction Stop\n if($control.PSIsContainer -or ($control.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $control.Length -gt 2048){throw 'MESH_LOCAL_CONTROL_INVALID'}\n $raw=[IO.File]::ReadAllText($control.FullName) | ConvertFrom-Json -ErrorAction Stop\n $keys=@($raw.PSObject.Properties.Name)\n if($keys.Count -ne 5 -or @($keys | Where-Object { $_ -notin @('version','mode','noticeVersion','confirmedOnDevice','updatedAt') }).Count -ne 0 -or ($raw.version -isnot [int] -and $raw.version -isnot [long]) -or $raw.version -ne 1 -or $raw.mode -isnot [string] -or $raw.mode -cne 'full' -or ($raw.noticeVersion -isnot [int] -and $raw.noticeVersion -isnot [long]) -or $raw.noticeVersion -ne 1 -or $raw.confirmedOnDevice -isnot [bool] -or $raw.confirmedOnDevice -ne $true -or $raw.updatedAt -isnot [string] -or $raw.updatedAt -cnotmatch '^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d(?:\\.\\d+)?Z$'){throw 'MESH_FULL_CONTROL_REQUIRED'}\n try { [void][datetimeoffset]::Parse($raw.updatedAt,[Globalization.CultureInfo]::InvariantCulture) } catch { throw 'MESH_FULL_CONTROL_REQUIRED' }\n ${task}\n if(Test-Path -LiteralPath (Join-Path $state 'KILL_SWITCH') -ErrorAction Stop){throw 'KILL_SWITCH_ACTIVE'}\n if(Test-Path -LiteralPath (Join-Path $state 'PRIVATE_HUMAN') -ErrorAction Stop){throw 'PRIVATE_HUMAN_ACTIVE'}\n $pcResult.verified=$true; $pcResult.reasonCode='OK'; $pcResult.data=$data\n} catch {\n $code=[string]$_.Exception.Message\n if($code -notin @('MESH_TARGET_USER_CHANGED','MESH_TARGET_STATE_UNTRUSTED','KILL_SWITCH_ACTIVE','PRIVATE_HUMAN_ACTIVE','MESH_LOCAL_CONTROL_INVALID','MESH_FULL_CONTROL_REQUIRED')){$code='MESH_TARGET_STATE_UNAVAILABLE'}\n $pcResult.reasonCode=$code\n}\nWrite-Output ('PC_MESH_RESULT:' + ($pcResult | ConvertTo-Json -Compress -Depth 5))`;
}

function validData(data,diagnostic,entry){
 if(!data||typeof data!=='object'||Array.isArray(data))return false;
 const schemas={identity:['computer','user'],windows_version:['caption','version','build','architecture'],agent_task:['state','lastRunTime','lastTaskResult'],update_service:['name','status','startType']};
 const keys=Object.keys(data).sort(),expected=schemas[diagnostic].toSorted();
 if(keys.length!==expected.length||keys.some((key,index)=>key!==expected[index]))return false;
 if(diagnostic==='agent_task')return typeof data.state==='string'&&data.state.length<=100&&typeof data.lastRunTime==='string'&&data.lastRunTime.length<=80&&Number.isInteger(data.lastTaskResult);
 if(Object.values(data).some(value=>typeof value!=='string'||value.length<1||value.length>512))return false;
 return diagnostic!=='identity'||data.user.toLowerCase()===entry.expectedUser.toLowerCase();
}
function parseResult(raw,deviceId,requestId,diagnostic,entry){
 if(typeof raw!=='string'||Buffer.byteLength(raw)>65536)throw fail('MESH_RESULT_UNVERIFIED',{effectOutcome:'unknown'});
 const lines=raw.split(/\r?\n/).filter(line=>line.startsWith('PC_MESH_RESULT:'));
 if(lines.length!==1)throw fail('MESH_RESULT_UNVERIFIED',{effectOutcome:'unknown'});
 let result;try{result=JSON.parse(lines[0].slice('PC_MESH_RESULT:'.length));}catch{throw fail('MESH_RESULT_UNVERIFIED',{effectOutcome:'unknown'});}
 if(result?.version!==1||result.deviceId!==deviceId||result.requestId!==requestId||result.diagnostic!==diagnostic||typeof result.verified!=='boolean'||
   !['OK','MESH_TARGET_STATE_UNAVAILABLE','MESH_TARGET_USER_CHANGED','MESH_TARGET_STATE_UNTRUSTED','KILL_SWITCH_ACTIVE','PRIVATE_HUMAN_ACTIVE','MESH_LOCAL_CONTROL_INVALID','MESH_FULL_CONTROL_REQUIRED'].includes(result.reasonCode)||result.verified&&(result.reasonCode!=='OK'||!validData(result.data,diagnostic,entry))||
   !result.verified&&(result.reasonCode==='OK'||result.data!==undefined)||
   Object.keys(result).some(key=>!['version','deviceId','requestId','diagnostic','verified','reasonCode','data'].includes(key)))throw fail('MESH_RESULT_UNVERIFIED',{effectOutcome:'unknown'});
 return result;
}

export class MeshControlTransport {
 constructor({origin,username,password,webSocketFactory=(url,options)=>new WebSocket(url,options),timeoutMs=18000}){
  const parsed=new URL(origin);
  if(parsed.protocol!=='https:'||parsed.origin!==origin||parsed.pathname!=='/'||parsed.search||parsed.hash||parsed.username||parsed.password||
    typeof username!=='string'||!username||typeof password!=='string'||!password||!Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>60000)throw fail('MESH_TRANSPORT_CONFIG_INVALID');
  this.url='wss://'+parsed.host+'/control.ashx';this.username=username;this.password=password;this.webSocketFactory=webSocketFactory;this.timeoutMs=timeoutMs;this.activeTargets=new Set();
 }
 async diagnostic({groupId,nodeId,deviceId,requestId,entry,diagnostic}){
  const script=meshDiagnosticScript({deviceId,requestId,entry,diagnostic});
  if(this.activeTargets.has(nodeId))throw fail('MESH_TARGET_BUSY',{effectOutcome:'not_started'});
  this.activeTargets.add(nodeId);
  // MeshCtrl gives runcommands its own response ID: sharing the list ID can
  // cross-wire replies when concurrent control.ashx requests are present.
  const listResponseId=randomUUID(),commandResponseId=randomUUID();let dispatched=false,phase='listing',settled=false,ws;
  try{
   ws=this.webSocketFactory(this.url,{headers:{'x-meshauth':Buffer.from(this.username).toString('base64')+','+Buffer.from(this.password).toString('base64')},rejectUnauthorized:true,maxPayload:524288,handshakeTimeout:this.timeoutMs});
   const raw=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(fail('MESH_RESPONSE_TIMEOUT',{effectOutcome:dispatched?'unknown':'not_started'})),this.timeoutMs);
    const done=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(value);};
    ws.once('open',()=>{try{ws.send(JSON.stringify({action:'nodes',meshid:groupId,responseid:listResponseId}),error=>{if(error)done(fail('MESH_TRANSPORT_UNAVAILABLE'));});}catch{done(fail('MESH_TRANSPORT_UNAVAILABLE'));}});
    ws.on('message',chunk=>{
     if(settled)return;
     let message;try{message=JSON.parse(chunk.toString());}catch{return;}
     if(message.action==='nodes'&&message.responseid===listResponseId&&phase==='listing'){
      const groupNodes=message.nodes?.[groupId];
      if(message.result&&message.result!=='ok'||!Array.isArray(groupNodes))return done(fail('MESH_NODE_SCOPE_UNVERIFIED'));
      const matches=groupNodes.filter(item=>item?._id===nodeId);
      if(matches.length!==1)return done(fail('MESH_NODE_SCOPE_UNVERIFIED'));
      if((matches[0].conn&1)!==1)return done(fail('MESH_NODE_OFFLINE'));
      phase='running';dispatched=true;
      // UserOnly is required: agent-mode execution can be SYSTEM and must
      // never interpret that identity as the owner's Windows session.
      try{ws.send(JSON.stringify({action:'runcommands',nodeids:[nodeId],type:2,cmds:script,responseid:commandResponseId,runAsUser:2,reply:true}),error=>{if(error)done(fail('MESH_DISPATCH_UNCERTAIN',{effectOutcome:'unknown'}));});}catch{done(fail('MESH_DISPATCH_UNCERTAIN',{effectOutcome:'unknown'}));}
     }else if(message.action==='runcommands'&&message.responseid===commandResponseId&&phase==='running'){
      if(typeof message.result!=='string')return done(fail('MESH_RESULT_UNVERIFIED',{effectOutcome:'unknown'}));
      done(null,message.result);
     }
    });
    ws.once('error',()=>done(fail('MESH_TRANSPORT_UNAVAILABLE',{effectOutcome:dispatched?'unknown':'not_started'})));
    ws.once('close',()=>done(fail('MESH_TRANSPORT_CLOSED',{effectOutcome:dispatched?'unknown':'not_started'})));
   });
   return parseResult(raw,deviceId,requestId,diagnostic,entry);
  }finally{ws?.terminate?.();this.activeTargets.delete(nodeId);}
 }
}

export function createMeshRecoveryService({config,transport}){
 return {async inspect({deviceId,diagnostic='identity',requestId=randomUUID()}){
  const id=deviceId?.toLowerCase();
  if(!config||!uuid.test(id??'')||!diagnostics.has(diagnostic)||!uuid.test(requestId))throw fail('MESH_INPUT_INVALID');
  if(config.disabledDevices?.includes(id))throw fail('MESH_DEVICE_DISABLED');
  const entry=config.devices[id];if(!entry)throw fail('MESH_DEVICE_NOT_ENROLLED');
  if(!winState.test(entry.stateDir??'')||!winUser.test(entry.expectedUser??''))throw fail('MESH_DIAGNOSTIC_NOT_ENROLLED');
  const result=await transport.diagnostic({groupId:config.groupId,nodeId:entry.nodeId,deviceId:id,requestId,entry,diagnostic});
  if(!result.verified)return {deviceId:id,requestId,diagnostic,error:{code:result.reasonCode},outcomeVerified:false};
  return {deviceId:id,requestId,diagnostic,data:result.data,outcomeVerified:true,transport:'meshcentral',authorization:'FRESH_TARGET_LOCAL_CONTROL'};
 }};
}
