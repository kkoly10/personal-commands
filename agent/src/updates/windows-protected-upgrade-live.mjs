import path from 'node:path';
import {randomUUID} from 'node:crypto';

export const windowsProtectedReadbackScriptMaxBytes=65536;

const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===keys.slice().sort().join(',');
const drivePath=value=>typeof value==='string'&&/^[A-Za-z]:\\[^\r\n\0]*$/.test(value)&&path.win32.normalize(value)===value;

// The cold producer binds the broker manifest to the runtime state directory;
// accepting its parent would pass local validation but fail the protected reader.
// This owner-development reader targets the verified C: Windows installation.
// Another system volume needs trusted OS-root discovery, not a caller-supplied
// alternate executable that could emit a forged protected readback.
export function validateWindowsProtectedReadbackConfig(input){
 if(!exact(input,['schemaVersion','deviceId','stateDirectory','protectedRoot','nonce','scriptSha256','powerShellPath'])||
  input.schemaVersion!==1||!uuid(input.deviceId)||!uuid(input.nonce)||!hex(input.scriptSha256)||
  !drivePath(input.stateDirectory)||!drivePath(input.protectedRoot)||!drivePath(input.powerShellPath)||
  input.powerShellPath!=='C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'||
  !/^C:\\Program Files\\PersonalCommandsMaintenance\\S-1-5-21-(?:[0-9]+-){3}[0-9]+$/i.test(input.protectedRoot)||
  !/^C:\\Users\\[^\\]+\\\.personal-commands-device\\runtime$/i.test(input.stateDirectory)){
  throw Object.assign(Error('WINDOWS_PROTECTED_READBACK_CONFIG_INVALID'),{code:'WINDOWS_PROTECTED_READBACK_CONFIG_INVALID'});
 }
 return structuredClone(input);
}

const literal=value=>`'${value.replaceAll("'","''")}'`;

// This is a fresh, ordinary owner process on the enrolled device. The script
// is in the administrator-owned cold transaction and its bytes are checked in
// that same PowerShell invocation before execution. It reads only protected
// state; it cannot claim that an offline device has been upgraded.
export function createLiveWindowsProtectedUpgradeReader({config,call,receipt,now=Date.now,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 const pinned=validateWindowsProtectedReadbackConfig(config);
 if(typeof call!=='function'||typeof receipt!=='function'||typeof now!=='function'||typeof wait!=='function')throw new TypeError('A live call and receipt transport are required');
 // The validated state directory is under the protected agent root. The
 // pinned script reads it explicitly; the process must start outside it.
 const cwd=path.win32.dirname(path.win32.dirname(pinned.stateDirectory));
 const script=path.win32.join(pinned.protectedRoot,'operator-handoffs',pinned.nonce,'payload','scripts','read-windows-protected-upgrade.ps1');
 // PowerShell progress records can appear as CLIXML output and break the
 // single-line authenticated readback contract despite a successful script.
 const command=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$p=${literal(script)};$expected=${literal(pinned.scriptSha256)};`+
  `if((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant() -cne $expected){throw 'MAINTENANCE_READBACK_SCRIPT_CHANGED'};`+
  `& $p -StateDirectory ${literal(pinned.stateDirectory)}`;
 const encoded=Buffer.from(command,'utf16le').toString('base64');
 return async function readInstalled({deviceId}={}){
  if(deviceId!==pinned.deviceId)throw Object.assign(Error('WINDOWS_PROTECTED_READBACK_DEVICE_MISMATCH'),{code:'WINDOWS_PROTECTED_READBACK_DEVICE_MISMATCH'});
  const requestId=randomUUID(),deadline=Date.now()+145000;
  let result;
  try{result=await call({deviceId,requestId,tool:'process.exec',args:{
   executable:pinned.powerShellPath,args:['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand',encoded],
   cwd,timeoutMs:120000,operationId:'protected-readback-'+randomUUID()
  }});}catch{/* A lost acknowledgement is reconciled by requestId, never replayed. */}
  if(result?.requestId!==undefined&&result.requestId!==requestId){
   throw Object.assign(Error('WINDOWS_PROTECTED_READBACK_RECEIPT_MISMATCH'),{code:'WINDOWS_PROTECTED_READBACK_RECEIPT_MISMATCH'});
  }
  while(!result||result.pending===true||['queued','dispatched'].includes(result.requestState)){
   if(Date.now()>=deadline)throw Object.assign(Error('WINDOWS_PROTECTED_READBACK_UNCONFIRMED'),{code:'WINDOWS_PROTECTED_READBACK_UNCONFIRMED',requestId});
   let status;try{status=await receipt({deviceId,requestId});}catch{
    throw Object.assign(Error('WINDOWS_PROTECTED_READBACK_UNCONFIRMED'),{code:'WINDOWS_PROTECTED_READBACK_UNCONFIRMED',requestId});
   }
   if(status?.requestId!==requestId)throw Object.assign(Error('WINDOWS_PROTECTED_READBACK_RECEIPT_MISMATCH'),{code:'WINDOWS_PROTECTED_READBACK_RECEIPT_MISMATCH'});
   if(status.state==='completed'){result=status.result;break;}
   if(!['queued','dispatched'].includes(status.state))throw Object.assign(Error('WINDOWS_PROTECTED_READBACK_UNCONFIRMED'),{code:'WINDOWS_PROTECTED_READBACK_UNCONFIRMED',requestId});
   await wait(500);
  }
  if(result?.exitCode!==0||result?.timedOut!==false||result?.outputComplete!==true||result?.truncated!==false||
   result?.sourceTruncated!==false||result?.moreAvailable!==false||!Array.isArray(result?.lines)||
   result.lines.length!==1||result.lines[0]?.kind!=='stdout'||result.lines[0]?.lineTruncated===true){
   throw Object.assign(Error('WINDOWS_PROTECTED_READBACK_INCOMPLETE'),{code:'WINDOWS_PROTECTED_READBACK_INCOMPLETE'});
  }
  let readback;try{readback=JSON.parse(result.lines[0].text);}catch{
   throw Object.assign(Error('WINDOWS_PROTECTED_READBACK_INVALID'),{code:'WINDOWS_PROTECTED_READBACK_INVALID'});
  }
  if(!readback||typeof readback!=='object'||Array.isArray(readback)||Object.hasOwn(readback,'observedAt')){
   throw Object.assign(Error('WINDOWS_PROTECTED_READBACK_INVALID'),{code:'WINDOWS_PROTECTED_READBACK_INVALID'});
  }
  return {...readback,observedAt:now()};
 };
}
